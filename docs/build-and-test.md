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

## Cross-platform CI (native build and offline smoke)

The GitHub Actions workflow builds on actual Windows x64 MSVC, Linux x64
and macOS ARM64 hosts, requires their expected native targets, and uses
Rust 1.100.1, the locked Rust dependency graph, formatting, Clippy, unit
tests and a release build. Its independent offline test runs the real CLI
doctor and tutorial against known results (80 microseconds observed wall
union and 45 microseconds RunTask self). It does not launch Chromium,
exercise browser attachment/recording or qualify a release on another OS.
Only the Windows x64 Chromium workflows have been qualified end to end
at the time of this alpha. Consult the actual CI result rather than assume
that the configured matrix has passed. An independently built Linux x64
M35 source snapshot also passed locked Rust tests, strict lint, native
release build, doctor, offline timeline and MCP discovery/refusal checks;
the live Chromium demo could not start under that cloud sandbox. This is
limited offline/native protocol evidence, not Linux browser support or a
qualified Linux release artifact. See release-validation.md.

The workflow uses read-only repository permissions, no persistent checkout
credential, no artifact publication, and no npm or browser installation.
Runner labels are from the [GitHub-hosted runner reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).
The same offline gate can be invoked on an already built native
executable using lab/ci-native.ps1 with its expected platform and version.

Further documentation: [DOM, storage, transport](m2-guide.md),
[source inspection](m3-guide.md), [Performance and Memory](m4-guide.md),
[Glint](glint-quickstart.md), [SDK](../sdk/README.md),
[MCP](native-mcp.md), [large imports](large-imports.md),
[agent workflow evidence](agent-repair-holdout.md). Use independent
application/UI/server truth in every new genuine investigation. Do not
interpret synthetic fixtures as a universal performance or quality guarantee.
