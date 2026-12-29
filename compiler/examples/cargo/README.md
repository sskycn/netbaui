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
