# NetbaUI Rust SDK

Use the netbaui-compiler crate with the project feature, pinned to a Git
revision. The default feature set remains a standalone HTML compiler.
See [the standalone consumer](https://github.com/sskycn/netbaui/blob/6e769735ed501847665e7777aefc0e3062d4f13d/compiler/rust/tests/sdk.rs) for a complete example.

* Use runtime_assets at packaging time. Write its relative paths beneath a new
  UI directory and pass that directory as ProjectOptions.ui_root. It contains
  the version, package exports, CSS and ES modules. No checkout is needed to run.
* init::run creates a project from a built-in template. ProjectOptions::read_settings
  returns the configuration file and effective options. Project::editor_settings
  returns the original configuration text and page, layout and asset directory
  names from the same read. Project::editor_links reports literal URL byte offsets.
* Use Project::open for incremental builds. dev_support::run owns one graph
  and serializes watcher builds with typed requests. Send Message::Stop on shutdown.
  The caller owns the Preview handle and must publish the new manifest after
  its own successful writes. Watcher publications are automatic.
* Use Project::production for distribution and verify for read-only comparison.
  Diagnostics use one-based line and UTF-16 column numbers.
