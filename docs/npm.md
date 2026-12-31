# npm releases

[简体中文](npm.zh-CN.md)

Install the browser library with `npm install @netba/ui`. [Netba CLI](https://github.com/sskycn/netbacli) provides all commands. Keep `netba` and its matching `ui/` directory together on PATH. Use `netba ui dev` for preview and `netba studio dev` with the separately installed Studio host for visual editing. The npm package ships browser assets and a programmatic Node adapter without a CLI.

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

The workflow runs CI, compares paths and file hashes from five builds, then assembles one public tarball. Each runner installs it offline with scripts disabled and checks exports and absence of native executables. Only the final job receives OIDC permission. It publishes the same archive to the public registry under `latest`. Check with `npm view @netba/ui version --registry=https://registry.npmjs.org/`. The checkout and [single-platform packages](compiler.md#install-from-a-private-archive) remain private.
