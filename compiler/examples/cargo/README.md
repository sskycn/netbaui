# NetbaUI native compiler and Cargo example

[Netba CLI](https://github.com/sskycn/netbacli) provides all commands. Keep `netba` and its matching `ui/` directory together on PATH. Use `netba ui dev` for preview and `netba studio dev` with the separately installed Studio host for visual editing. The npm package ships browser assets and a programmatic Node adapter without a CLI.

From `compiler/examples/cargo`, run the following commands.

```sh
netba ui --version
netba ui check
netba ui build --manifest --max-compress
```

Serve the generated `dist/` over HTTP. For a separate project run `netba ui init` in an empty directory, then `netba ui dev` to preview local changes.

## Embed the same site

With Cargo installed, run these commands in the example project. In a source checkout, set `NETBA_BIN` to the absolute path to the executable from the extracted archive first.

```sh
cargo run --locked --offline -- index.html
cargo run --locked --offline -- index.html br > index.html.br
cargo run --locked --offline -- index.html gzip > index.html.gz
```

The example writes the response body to stdout and header information to stderr. It has no dependencies. Copy `build.rs` into a Rust application, keep the config and web source tree together, and include the generated module as shown in `src/main.rs`. Cargo watches the executable, existing config, UI distribution and source tree.

`site::get("index.html")` accepts an exact decoded project-relative path with no leading slash. It returns a static asset with `path`, `content_type`, `bytes` and optional `brotli` and `gzip`. `site::ASSETS` lists all public originals. The application maps URLs, selects an encoding, and handles response headers and errors. Use the original MIME type, `Content-Encoding: br` for Brotli or `Content-Encoding: gzip` for Gzip, and `Vary: Accept-Encoding` on negotiated responses. A missing asset returns `None`. Never serve build state or the compiler installation.

## Create and release a project

Add the extracted tool directory to PATH. Run `netba ui init site --template workshop`, enter site and use `netba ui dev --reload` to edit the SSG schedule and client counter. Use `--template shell` for the Studio workbench or `--template admin` for a sample console. Stop dev with Ctrl+C before switching to a production build.

```sh
netba ui check
netba ui test
netba ui analyze
netba ui release site-v1
netba ui preview --out-dir site-v1
```

Test includes static accessibility and obsolete element checks. Release builds and verifies a new directory relative to the configuration. Use a fresh name for each version. Keep the manifest for the read-only server and private SSR configuration outside the public site. Update the entire tool directory as a unit. Rebuild with the matching compiler before switching a site to a new server. Keep the previous release and tool together for rollback.

For a NetbaServer 0.1 application, use the optional example/netbaserver.rs module in a host crate with bytes 1 and http 1. Register Website before planning and add an instance using the website module with an HTTP endpoint. With a matching compiler the configured base (default /) serves index.html. Exact ASCII paths support identity, Brotli and Gzip negotiation and 406 responses. Set precompress to true to embed smaller variants. The runtime derives Content-Length from the same static bytes for GET and HEAD and only sends a body for GET. The ordinary Cargo example has no server dependency.

## Fleetdesk operations console

Copy `examples/applications/fleetdesk/` from the NetbaUI repository into a workspace. From the copy, run `netba ui openapi --check` and `netba ui dev --reload` with this kit on PATH. The `fleetdesk/README.md` guide describes the six pages, fictional data, HTTP adapter and optional SSR. No installation of Node or Cargo is needed.
