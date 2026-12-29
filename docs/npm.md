# npm releases

[简体中文](npm.zh-CN.md)

Once a version is published, install it with `npm install @netba/ui`. Run `npx netbaui --version` to check the CLI. Browser imports such as `@netba/ui/styles.css` and `@netba/ui/table` do not load the compiler.

One download includes native executables for macOS (ARM64 and x64), Linux (ARM64 and x64, built on Ubuntu 24.04 with glibc) and Windows x64. This costs more disk space but needs no install script, secondary download or platform package. The Node wrapper selects the host binary. For other systems, set `NETBAUI_RS` to a compatible executable of the same version. Alpine/musl is not a build target.

## First publication

1. Run [Publish to npm](https://github.com/sskycn/netbaui/actions/workflows/publish.yml) manually on main. Manual runs never publish. Wait for all five installation checks to pass. Download and unzip the `npm-package` artifact from that run within seven days.
2. If the package does not exist, use an npm account with two-factor authentication and permission to create packages in `@netba`. From the extracted directory, run the following commands with the actual filename. The last command publishes the first version publicly. Skip this step for an existing package.

   ```sh
   npm login --registry=https://registry.npmjs.org/
   npm publish ./netba-ui-0.13.0.tgz --access public --registry=https://registry.npmjs.org/
   ```

3. Before the next release, open the package's **Settings → Trusted publishing** on npmjs.com. Select GitHub Actions, owner `sskycn`, repository `netbaui` and workflow filename `publish.yml`. Leave Environment blank and enable direct `npm publish`. No npm secret is required. Complete the first successful trusted publish within two days of setup or recreate the connection. See [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) and [package prerequisites](https://docs.npmjs.com/cli/commands/npm-trust/).

## Subsequent releases

Update the package version, changelog, README files and API inventory together. Publish a stable GitHub Release from the reviewed commit with a matching unused tag such as `v0.13.1` for version `0.13.1`. A push, tag alone or prerelease does not publish. Never reuse the initial version.

The workflow runs CI, compares the native and private archives, then assembles one public tarball. Each runner installs it offline with scripts disabled and builds a sample. Only the final job receives OIDC permission. It publishes the same archive to the public registry under `latest`. Check with `npm view @netba/ui version --registry=https://registry.npmjs.org/`. The checkout and [single-platform packages](compiler.md#install-from-a-private-archive) remain private.
