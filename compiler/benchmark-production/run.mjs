// Run this harness unchanged against both releases. See docs/compiler-benchmark.md.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  rmSync, statSync, writeFileSync
} from 'node:fs';
import { createServer } from 'node:http';
import { cpus, tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';

const ui = realpathSync(process.argv[2] || resolve(import.meta.dirname, '../..'));
const release = realpathSync(process.argv[3] || join(ui, 'compiler/rust/target/release'));
const binary = resolve(process.env.NETBA_BIN || join(release, 'netba'));
const nativeEnv = { ...process.env, LC_ALL: 'C', PATH: '' };
const runs = 5;
const sha = data => createHash('sha256').update(data).digest('hex');
function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}
const settings = { maxCompress: true, manifest: true, precompress: true, outDir: 'site' };

const agri = ['agri/index.html', 'agri/farms.html', 'agri/devices.html', 'agri/farm.html', 'agri/settings.html'];
const workloads = {
  examples: {
    edit: ['pages/agri/farms.html', '登记农场', '更新农场'],
    visits: [
      ['index.html'], ['native.html'], ['interactive.html'], ['select.html'],
      ['static/index.html', 'static/about.html'],
      [...agri, ...agri],
      ...agri.slice(1).map(route => [route]),
      ['static/about.html'],
      ['index.html', 'agri/index.html', 'interactive.html', 'select.html', 'static/index.html', 'index.html'],
      ['interactive.html', 'index.html', 'native.html', 'interactive.html']
    ]
  },
  static: { edit: ['pages/0.html', 'Field 0', 'Plot 0'], visits: [['0.html', '1.html', '0.html']] },
  mixed: {
    edit: ['pages/1.html', 'Field 1', 'Plot 1'],
    visits: [['1.html', '2.html', '0.html', '1.html'], ['0.html', '1.html', '0.html']]
  }
};

function fixture(cwd, name) {
  const src = join(cwd, 'src');
  mkdirSync(cwd);
  writeFileSync(join(cwd, 'netbaui.config.json'), JSON.stringify(settings));
  if (name === 'examples') {
    cpSync(join(import.meta.dirname, '../examples/src'), src, { recursive: true });
  } else {
    const write = (path, code) => {
      mkdirSync(dirname(join(src, path)), { recursive: true });
      writeFileSync(join(src, path), code);
    };
    write('components/field.html', '<nb-card title="{{nb:label}}"><nb-input label="Area"></nb-input><nb-slot></nb-slot></nb-card>');
    if (name === 'mixed') {
      const icon = readFileSync(join(import.meta.dirname, '../examples/src/assets/leaf.svg'));
      write('a.svg', icon);
      write('b.svg', icon);
      write('scripts/shared.js', 'export function attach(n) { document.querySelector("#load").onclick = async () => {' +
        'document.querySelector("output").textContent = (await import("./lazy.js")).describe(n); }; }');
      write('scripts/lazy.js', 'export function describe(n) { return "Harvest " + n; }');
    }
    for (let i = 0; i < 32; i++) {
      const title = 'Field ' + i;
      let body = '<nb-use src="../components/field.html" label="' + title + '">' +
        '<nb-tag>Rice</nb-tag><nb-button variant="primary">Save</nb-button></nb-use>';
      if (name === 'mixed' && i % 4) {
        write('scripts/' + i + '.js', 'import { attach } from "./shared.js"; attach(' + i + ');');
        body += '<img src="../' + (i % 2 ? 'a' : 'b') + '.svg" width="32" height="32" alt="">' +
          '<nb-button open="edit">Edit</nb-button><nb-dialog id="edit" title="Details">Rice</nb-dialog>' +
          '<button type="button" id="load">Load</button><output></output>' +
          '<script type="module" src="../scripts/' + i + '.js"></script>';
      }
      write('pages/' + i + '.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' +
        title + '</title></head><body class="nb-body"><main>' + body + '</main></body></html>');
    }
  }
  const inputs = readdirSync(src, { recursive: true }).sort().filter(p => statSync(join(src, p)).isFile());
  return sha(JSON.stringify(inputs.map(p => [p, sha(readFileSync(join(src, p)))])));
}

function build(cwd, out, compressed, root = ui, cli = binary) {
  const mac = process.platform === 'darwin';
  const args = [...(mac ? ['-l'] : ['-f', '%M maximum resident set size']),
    cli, 'build', '--ui-root', root, '--out-dir', out, compressed ? '--precompress' : '--no-precompress'];
  const start = performance.now();
  const result = spawnSync('/usr/bin/time', args, { cwd, encoding: 'utf8', env: nativeEnv });
  const ms = +(performance.now() - start).toFixed(3);
  assert.equal(result.status, 0, result.error?.message || result.stderr);
  const rss = result.stderr.match(/(\d+)\s+maximum resident set size/);
  assert.ok(rss, result.stderr);
  return { ms, rssBytes: Number(rss[1]) * (mac ? 1 : 1024) };
}

function linkDriver(driver, dir, mode) {
  // Match the release that produced the library. The former fat LTO build
  // supplies bitcode-only dependencies, older releases use rustc defaults.
  const flags = {
    compact: ['-Copt-level=s', '-Clto=off', '-Ccodegen-units=8'],
    off: ['-O', '-Clto=off', '-Ccodegen-units=4'],
    fat: ['-O', '-Clto=fat', '-Ccodegen-units=1'],
    legacy: ['-O']
  };
  assert.ok(Object.hasOwn(flags, mode), 'Unknown release profile ' + mode);
  execFileSync('rustc', ['+1.100.0', '--edition', '2024', ...flags[mode],
    join(import.meta.dirname, 'incremental.rs'),
    '--extern', 'netbaui_compiler=' + join(dir, 'libnetbaui_compiler.rlib'),
    ...globSync(['deps', 'build/*/*/out'], { cwd: dir }).map(p => '-Ldependency=' + join(dir, p)),
    '-o', driver]);
}

function editSeries(cwd, driver, root, edit) {
  const series = execFileSync(driver, [root, ...edit, String(runs)], { cwd, encoding: 'utf8', env: nativeEnv })
    .trim().split('\n').map(Number);
  assert.equal(series.length, 2 * runs);
  return { edits: series.slice(0, runs), fresh: series.slice(runs) };
}

function pairedBuilds(work, driver, control) {
  const before = realpathSync(control);
  const previous = join(work, 'previous');
  const controlDir = join(before, 'compiler/rust/target/release');
  const controlMode = process.env.NETBAUI_BENCH_PAIR_LTO ?? 'fat';
  linkDriver(previous, controlDir, controlMode);
  const versions = {
    before: { driver: previous, root: before, cli: join(controlDir, 'netbaui-rs') },
    after: { driver, root: ui, cli: binary }
  };
  const result = { blocks: 16, runs, controlMode, controlHash: sha(readFileSync(versions.before.cli)), workloads: {} };
  for (const [name, { edit }] of Object.entries(workloads)) {
    function measure(compressed) {
      const cwd = join(work, 'paired-' + name + '-' + compressed);
      const sourceHash = fixture(cwd, name);
      writeFileSync(join(cwd, 'netbaui.config.json'), JSON.stringify({ ...settings, precompress: compressed }));
      const samples = { before: [], after: [] };
      let hashes;
      for (let block = 0; block < result.blocks; block++) {
        for (const key of block % 2 ? ['after', 'before'] : ['before', 'after']) {
          const v = versions[key];
          const out = join(cwd, 'cold-' + block + '-' + key);
          const cold = build(cwd, out, compressed, v.root, v.cli);
          const files = Object.fromEntries(readdirSync(out, { recursive: true }).sort()
            .filter(p => statSync(join(out, p)).isFile()).map(p => [p, sha(readFileSync(join(out, p)))]));
          hashes ??= files;
          assert.deepEqual(files, hashes, name + ' cold output bytes');
          samples[key].push({ cold, ...editSeries(cwd, v.driver, v.root, edit) });
          const manifest = sha(readFileSync(join(cwd, 'site/netbaui-manifest.json')));
          assert.equal(manifest, hashes['netbaui-manifest.json'], name + ' restored manifest');
        }
      }
      const summary = blocks => ({
        coldMs: median(blocks.map(b => b.cold.ms)), rssBytes: median(blocks.map(b => b.cold.rssBytes)),
        editMs: median(blocks.flatMap(b => b.edits)),
        freshEditMs: median(blocks.flatMap(b => b.fresh)), samples: blocks
      });
      return { sourceHash, hashes, before: summary(samples.before), after: summary(samples.after) };
    }
    result.workloads[name] = { ...measure(true), plain: measure(false) };
  }
  return result;
}

function timeBuilds(cwd, driver, edit) {
  const production = [], withoutEncodings = [];
  for (let i = 0; i < runs; i++) {
    withoutEncodings.push(build(cwd, 'plain' + i, false));
    production.push(build(cwd, 'out' + i, true));
  }
  const manifest = i => readFileSync(join(cwd, 'out' + i, 'netbaui-manifest.json'));
  const first = manifest(0);
  for (let i = 1; i < runs; i++) assert.deepEqual(manifest(i), first, 'Deterministic production manifest');
  const { edits, fresh } = editSeries(cwd, driver, ui, edit);
  return {
    coldMs: median(production.map(s => s.ms)), rssBytes: median(production.map(s => s.rssBytes)),
    withoutEncodingsMs: median(withoutEncodings.map(s => s.ms)), editMs: median(edits),
    freshEditMs: median(fresh), samples: { production, withoutEncodings, edits, fresh }
  };
}

function assets(dir, manifest) {
  const sizes = { raw: 0, brotli: 0, gzip: 0, nativeGzip: manifest.gzip ? 0 : null };
  const files = new Map();
  const encoded = new Map([...(manifest.brotli || []), ...(manifest.gzip || [])].map(f => [f.path, f.hash]));
  for (const { path, hash, bytes } of manifest.files) {
    const file = join(dir, path);
    const source = readFileSync(file);
    assert.equal(source.length, bytes);
    assert.equal(sha(source), hash);
    const br = existsSync(file + '.br') ? readFileSync(file + '.br') : null;
    const gz = existsSync(file + '.gz') ? readFileSync(file + '.gz') : null;
    if (br) assert.deepEqual(brotliDecompressSync(br), source);
    if (gz) assert.deepEqual(gunzipSync(gz), source);
    if (manifest.brotli && br) assert.equal(sha(br), encoded.get(path + '.br'));
    if (manifest.gzip && gz) assert.equal(sha(gz), encoded.get(path + '.gz'));
    sizes.raw += bytes;
    sizes.brotli += br?.length ?? bytes;
    // The old release does not emit Gzip. Use one encoder for both sets of files.
    const gzip = Math.min(bytes, gzipSync(source, { level: 9 }).length);
    sizes.gzip += gzip;
    if (manifest.gzip) sizes.nativeGzip += gz?.length ?? bytes;
    files.set('/' + path, { source, br, gzip });
  }
  return { sizes, files };
}

// Change one setting at a time. These effects can overlap, e.g. changing the
// selected stylesheet also changes how well HTML compresses after inlining.
function alternatives(cwd) {
  const variants = {
    readable: ['--html-mode', 'readable'],
    fullCss: ['--css-mode', 'full'],
    sharedCss: ['--css-mode', 'shared'],
    modules: ['--js-mode', 'modules']
  };
  return Object.fromEntries(Object.entries(variants).map(([out, args]) => {
    execFileSync(binary, ['build', '--ui-root', ui, '--out-dir', out, ...args], { cwd, env: nativeEnv });
    const dir = join(cwd, out);
    const manifest = JSON.parse(readFileSync(join(dir, 'netbaui-manifest.json')));
    return [out, { ...assets(dir, manifest).sizes, files: manifest.files.length }];
  }));
}

const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

async function measureLoads(browser, files, name, visits) {
  const requests = [], errors = [], journeys = [];
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const file = files.get(path);
    if (!file) {
      if (path !== '/favicon.ico') errors.push('Unexpected URL ' + path);
      response.writeHead(404).end();
      return;
    }
    const ext = extname(path);
    const br = request.headers['accept-encoding']?.includes('br') && file.br;
    const body = br || file.source;
    requests.push({ path, bytes: body.length, encoding: br ? 'br' : 'identity' });
    response.writeHead(200, {
      'Content-Type': types[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
      'Content-Length': body.length,
      ...(br ? { 'Content-Encoding': 'br' } : {})
    }).end(body);
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/';
    const read = () => {
      // Concurrent HTTP requests can arrive in different orders.
      const responses = requests.splice(0).sort((a, b) => a.path.localeCompare(b.path));
      return {
        bytes: responses.reduce((n, r) => n + r.bytes, 0),
        raw: responses.reduce((n, r) => n + files.get(r.path).source.length, 0),
        gzip: responses.reduce((n, r) => n + files.get(r.path).gzip, 0),
        requests: responses.length, responses
      };
    };
    for (const pages of visits) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
      page.setDefaultTimeout(5000);
      page.on('pageerror', error => errors.push(error.message));
      page.on('requestfailed', request => errors.push(request.url()));
      const steps = [];
      for (const route of pages) {
        await page.goto(base + route);
        if (route === 'select.html') {
          await page.locator('[role="combobox"][aria-autocomplete="list"]').waitFor();
        }
        if (route === 'agri/farms.html') await page.getByRole('link', { name: '云溪农场' }).waitFor();
        // Include the first painted frame after the native controls have been
        // enhanced. Keep full PNG and accessibility equality across revisions.
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        const screenshot = sha(await page.screenshot({ animations: 'disabled', fullPage: true }));
        const accessibility = sha(await page.locator('body').ariaSnapshot());
        const step = { route, ...read(), screenshot, accessibility };
        assert.ok(step.responses.some(r => r.path === '/' + route), route);
        if (route === 'interactive.html' || (name === 'mixed' && route !== '0.html')) {
          await page.getByRole('button', { name: name === 'mixed' ? 'Edit' : 'Add site' }).click();
          await page.getByRole('dialog').waitFor();
          await page.keyboard.press('Escape');
          await page.getByRole('dialog').waitFor({ state: 'hidden' });
        }
        if (name === 'mixed' && route !== '0.html') {
          await page.getByRole('button', { name: 'Load' }).click();
          await page.getByText('Harvest ' + parseInt(route), { exact: true }).waitFor();
          step.onDemand = read();
        }
        if (name === 'static') {
          assert.equal(await page.getByLabel('Area').count(), 1);
          await page.evaluate(() => {
            document.documentElement.dataset.nbTheme = 'dark';
            document.documentElement.dataset.nbDensity = 'compact';
          });
          step.dark = sha(await page.screenshot({ animations: 'disabled', fullPage: true }));
          assert.notEqual(step.dark, step.screenshot);
        }
        steps.push(step);
      }
      await page.close();
      journeys.push(steps);
      if (name === 'examples' && pages.length === 2 * agri.length) {
        for (const step of steps.slice(agri.length)) {
          assert.deepEqual(step.responses.map(r => r.path), ['/' + step.route], 'Agri cache hit');
        }
      }
    }
    assert.deepEqual(errors, []);
    return journeys;
  } finally {
    server.close();
  }
}

const work = realpathSync(mkdtempSync(join(tmpdir(), 'netbaui-production-')));
try {
  const version = execFileSync(binary, ['--version'], { encoding: 'utf8', env: nativeEnv }).trim();
  assert.equal(version, JSON.parse(readFileSync(join(ui, 'package.json'))).version, 'Compiler and UI must match');
  const driver = join(work, 'incremental');
  const lto = process.env.NETBAUI_BENCH_LTO ?? 'compact';
  const mode = lto === '0' ? 'legacy' : lto === '1' ? 'fat' : lto;
  linkDriver(driver, release, mode);
  const report = {
    compiler: { version, bytes: statSync(binary).size, sha256: sha(readFileSync(binary)), lto: mode === 'fat', mode },
    system: { cpu: cpus()[0]?.model, arch: process.arch, platform: process.platform, node: process.version },
    settings, runs, workloads: {}
  };
  if (process.env.NETBAUI_BENCH_PAIR) {
    report.paired = pairedBuilds(work, driver, process.env.NETBAUI_BENCH_PAIR);
  }
  const bundles = {};
  for (const [name, { edit }] of Object.entries(workloads)) {
    const cwd = join(work, name);
    const sourceHash = fixture(cwd, name);
    const timing = timeBuilds(cwd, driver, edit);
    const dir = join(cwd, 'out0');
    const bytes = readFileSync(join(dir, 'netbaui-manifest.json'));
    const manifest = JSON.parse(bytes);
    const { sizes, files } = assets(dir, manifest);
    bundles[name] = files;
    const noScript = manifest.pages.filter(p => p.scriptFree).length;
    assert.equal(noScript, { examples: 4, static: 32, mixed: 8 }[name]);
    if (name === 'static') assert.equal(manifest.totals.js, 0);
    const manifestHash = sha(bytes);
    report.workloads[name] = { sourceHash, manifestHash, timing, files: manifest.files.length, noScript, totals: manifest.totals, sizes };
  }
  for (const name of Object.keys(workloads)) {
    report.workloads[name].alternatives = alternatives(join(work, name));
  }
  // Partial rasterization can round antialiased corners differently on two
  // visits to the same input. Use one software raster thread in both runs.
  report.system.chromiumArgs = ['--disable-partial-raster', '--disable-gpu-rasterization', '--num-raster-threads=1'];
  const browser = await chromium.launch({ args: report.system.chromiumArgs });
  try {
    report.system.chromium = browser.version();
    for (const [name, { visits }] of Object.entries(workloads)) {
      const journeys = await measureLoads(browser, bundles[name], name, visits);
      report.workloads[name].journeys = journeys;
      if (name === 'examples') {
        const summarize = steps => Object.fromEntries(['raw', 'bytes', 'gzip', 'requests'].map(key =>
          [key, steps.reduce((total, step) => total + step[key], 0)]));
        const tour = journeys.find(steps => steps.length === 2 * agri.length);
        const cold = new Map(journeys.map(([first]) => [first.route, first]));
        assert.equal(cold.size, 11, 'A fresh browser context for every example');
        report.workloads[name].transfers = {
          cold: summarize([...cold.values()]),
          agri: summarize(tour.slice(0, agri.length)),
          agriLastThree: summarize(tour.slice(2, agri.length)),
          repeat: summarize(tour.slice(agri.length)),
          fromStatic: summarize(journeys.at(-2)), fromInteractive: summarize(journeys.at(-1))
        };
      }
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(report, null, 2));
  if (process.argv[4]) {
    const reference = JSON.parse(readFileSync(process.argv[4]));
    if (report.paired) assert.equal(report.paired.controlHash, reference.compiler.sha256);
    assert.deepEqual(report.settings, reference.settings);
    for (const [name, result] of Object.entries(report.workloads)) {
      const checks = r => r.journeys.flat().map(({ route, screenshot, dark, accessibility }) =>
        ({ route, screenshot, dark, accessibility }));
      const original = reference.workloads[name];
      assert.equal(result.sourceHash, original.sourceHash);
      if (report.paired) {
        assert.equal(report.paired.workloads[name].sourceHash, original.sourceHash);
        assert.equal(report.paired.workloads[name].plain.sourceHash, original.sourceHash);
        assert.equal(report.paired.workloads[name].hashes['netbaui-manifest.json'], result.manifestHash);
        assert.equal(result.manifestHash, original.manifestHash, name + ' production manifest');
        assert.deepEqual(result.sizes, original.sizes);
        assert.deepEqual(result.journeys, original.journeys, name + ' browser transfers and snapshots');
      }
      assert.deepEqual(checks(result), checks(original), name + ' browser snapshots');
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
