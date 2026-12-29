# NetbaUI native compiler and Cargo example

Extract the archive for the build host. Keep `netbaui-rs` and its matching `ui/` directory together. The executable runs on the build machine. Generated pages contain ordinary HTML, CSS, ES modules and static files. Do not deploy this toolchain as a website.

From the archive root on macOS or Linux, try a static build with no Node or Rust installation.

```sh
export NETBAUI_RS="$PWD/netbaui-rs"
cd example
"$NETBAUI_RS" --version
"$NETBAUI_RS" check
"$NETBAUI_RS" build --manifest --max-compress
```

On Windows x64, start PowerShell in the extracted archive root.

```powershell
$env:NETBAUI_RS = (Resolve-Path ./netbaui-rs.exe).Path
Set-Location example
& $env:NETBAUI_RS --version
& $env:NETBAUI_RS check
& $env:NETBAUI_RS build --manifest --max-compress
```

Serve the generated `dist/` over HTTP. For a separate project run `netbaui-rs init` in an empty directory, then `netbaui-rs dev` to preview local changes.

## Embed the same site

With Cargo installed, run these commands in the example project. In a source checkout, set `NETBAUI_RS` to the absolute path to the executable from the extracted archive first.

```sh
cargo run --locked --offline -- index.html
cargo run --locked --offline -- index.html br > index.html.br
cargo run --locked --offline -- index.html gzip > index.html.gz
```

The example writes the response body to stdout and header information to stderr. It has no dependencies. Copy `build.rs` into a Rust application, keep the config and web source tree together, and include the generated module as shown in `src/main.rs`. Cargo watches the executable, existing config, UI distribution and source tree.

`site::get("index.html")` accepts an exact decoded project-relative path with no leading slash. It returns a static asset with `path`, `content_type`, `bytes` and optional `brotli` and `gzip`. `site::ASSETS` lists all public originals. The application maps URLs, selects an encoding, and handles response headers and errors. Use the original MIME type, `Content-Encoding: br` for Brotli or `Content-Encoding: gzip` for Gzip, and `Vary: Accept-Encoding` on negotiated responses. A missing asset returns `None`. Never serve build state or the compiler installation.

## Create and release a project

Add the extracted tool directory to PATH. Run `netbaui-rs init site --template workshop`, enter site and use `netbaui-rs dev --reload` to edit the SSG schedule and client counter. Use `--template shell` for the Studio workbench or `--template admin` for a sample console. Stop dev with Ctrl+C before switching to a production build.

```sh
netbaui-rs check
netbaui-rs test
netbaui-rs analyze
netbaui-rs release site-v1
netbaui-rs preview --out-dir site-v1
```

Test includes static accessibility and obsolete element checks. Release builds and verifies a new directory relative to the configuration. Use a fresh name for each version. Keep the manifest for the read-only server and private SSR configuration outside the public site. Update the entire tool directory as a unit. Rebuild with the matching compiler before switching a site to a new server. Keep the previous release and tool together for rollback.

For a NetbaServer 0.1 application, use the optional example/netbaserver.rs module in a host crate with bytes 1 and http 1. Register Website before planning and add an instance using the website module with an HTTP endpoint. With a matching compiler the configured base (default /) serves index.html. Exact ASCII paths support identity, Brotli and Gzip negotiation and 406 responses. Set precompress to true to embed smaller variants. The runtime derives Content-Length from the same static bytes for GET and HEAD and only sends a body for GET. The ordinary Cargo example has no server dependency.

## Fleetdesk operations console

Copy the included `fleetdesk/` directory into a workspace. From the copy, run `netbaui-rs openapi --check` and `netbaui-rs dev --reload` with this kit on PATH. The `fleetdesk/README.md` guide describes the six pages, fictional data, HTTP adapter and optional SSR. No installation of Node or Cargo is needed.
