# Build and validate TraceGlint

Windows x64 native development requires Rust and its MSVC linker. The CLI
does not depend on Node. Tests involving Playwright/official MCP clients use
the locked Node development packages. The CLI's demo uses an installed system
Chrome and creates/cleans its own disposable browser.

~~~powershell
cargo build --locked
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
npm ci --ignore-scripts
npm run typecheck
npm run probe
npm test
~~~

For a reproducible optimized Windows candidate (PowerShell 7 and the exact
locked dependencies), run `pwsh -NoProfile -File lab/release-build.ps1` and
`pwsh -NoProfile -File lab/bundle-release.ps1`. Add `-Offline` to the build
when the exact Cargo cache is already present. These scripts prepare local
archives, checksum manifests and third-party notices; they do not publish.

For the actual standalone first-use harness, set TRACEGLINT_BIN to the
optimized binary and run `node lab/m35-first-use.ts`. This copies the binary
to a fresh directory, uses a system-only child PATH, runs doctor and demo,
and terminates only a new demonstration owner to confirm private cleanup.
The complete bundle validation also extracts the prepared archives and
rebuilds from locked source in a fresh directory; see
[release validation](release-validation.md).

Further documentation: [DOM, storage, transport](m2-guide.md),
[source inspection](m3-guide.md), [Performance and Memory](m4-guide.md),
[Glint](glint-quickstart.md), [SDK](../sdk/README.md),
[MCP](native-mcp.md), [large imports](large-imports.md),
[agent workflow evidence](agent-repair-holdout.md). Use independent
application/UI/server truth in every new genuine investigation. Do not
interpret synthetic fixtures as a universal performance or quality guarantee.
