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

## Additional hosted live browser smoke (development source)

An independent prospective live workflow selects actual hosted Ubuntu x64
and macOS ARM64 runners, checks the exact native Rust host and lockfile,
then uses the system Chrome installation in a fresh portable directory
with isolated HOME/TMPDIR. It runs the actual CLI doctor/offline oracle,
isolated real demo with HTTP 409 → 204 and independent UI/server/reload,
startup refusal on an unusable temporary directory, and abrupt termination
of only its own disposable demo owner. It confirms private process/profile
cleanup and an unrelated temporary canary. Browser sandbox is not disabled;
no personal profile, credential, arbitrary executable override, external
application or package installation is used. Linux discovery checks only
fixed ordinary system paths (google-chrome, google-chrome-stable, chromium,
in that order). An actual launch failure is not retried with weakened flags.

The first actual run on source fa3cb5b (Native offline run 53173826734,
live run 53173826727) built on both Unix targets and passed the native
offline matrix. The Linux native positive demo returned success and reached
the independent Python check; that outer check incorrectly required
byteDrops, an active-detail metric absent from the public sealed-summary
coverage (the public aggregate dropped includes byte overflow). The macOS
positive demo returned exit 5 after doctor/offline and startup-refusal
checks; the initial harness suppressed its exact native error code/phase.
Neither live job completed successfully. This follow-up checks the actual
sealed coverage fields without defaulting missing counts, and retains fixed
native error/phase categories and synthetic readiness document counts
without printing raw stdout/stderr, paths or credentials. Native semantics,
timeouts, browser sandbox, business and cleanup gates remain unchanged.
The exact new Windows demo and abrupt cleanup passed, and the corrected
oracle accepted both actual sealed cases, rejected 12 missing/invalid
coverage cases, and verified allowlisted diagnostic formatting. Do not
interpret this local fix as a passed Unix live job; only a subsequent actual
green hosted gate qualifies the respective demo. Even a green live demo is
not full platform, profiling, packaging or release qualification.

The follow-up hosted live run 53174943435 passed the complete Linux x64
smoke on commit 68385ec (Chrome 158.0.8127.88, including cleanup and
startup refusal). The macOS job reached the actual driver connection and
page target but timed out waiting for the first document, reporting zero
fixture document loads. A specific portability hazard was found: BSD
accept may inherit the listener's nonblocking state, unlike Linux. The
fixture now explicitly normalizes each accepted socket to blocking mode
so its existing bounded I/O timeout can work. The fixed timeouts, browser
flags, navigation and independent application/cleanup checks are unchanged.
A delayed real loopback request on an explicitly nonblocking accepted
socket is covered by a regression test on all native targets. Additional
failure-only counts distinguish accepted synthetic connections from I/O
errors without exposing input. This is a hypothesis for the actual macOS
failure; the next hosted run is needed to establish its outcome.

Run 53175781140 on 54d187b again passed Linux live and the complete
three-platform native/offline run 53175781119 passed. The actual macOS
readiness failure persisted after the socket normalization: zero document
loads, three accepted connections, two I/O errors. The next scoped change
uses the private guardian's sole initial blank page and explicit Page.enable
and Page.navigate, as the previously verified owned launch flow does. A
real navigation result and exact frame/loader, document, origin and
independent stored-state evidence are required. Only bounded synthetic
connection/read/request counts and fixed navigation error categories are
disclosed when this fixture fails; no raw request, URL or browser output.
The sandbox, I/O and readiness timeouts and cleanup/app gates remain. The
macOS live cause is not established and this change does not qualify macOS.

Latest verified development-source run on 87f19b6 (2027-01-01 UTC):
[native/offline 53176425649](https://github.com/aquaori/TraceGlint/actions/runs/53176425649)
passed Windows x64, Ubuntu x64 and macOS ARM64.
[Live 53176425551](https://github.com/aquaori/TraceGlint/actions/runs/53176425551)
passed Ubuntu x64, including the actual disposable 409/204 app/reload
independent oracle, startup refusal and abrupt owner death cleanup.
macOS ARM64 was **not** qualified: explicit CDP navigation timed out,
three accepted synthetic fixture connections each encountered the bounded
read timeout without receiving any bytes, zero document loads, no EOF,
malformed or unexpected complete HTTP command. The native regression
using a deliberately delayed actual loopback request passed on macOS.
These observations narrow but do not establish the browser/runner cause;
no proxy or sandbox weakening, timeout extension, false check or further
blind retry was applied. The separate hosted live job is correctly red
on macOS. This does not change the released Windows-only alpha-2 assets.


## Local Linux x64 portable candidate (unpublished)

`python3 lab/bundle-unix.py --commit COMMIT --engine-sha256 ORDINAL_SHA256`
requires a clean reviewed checkout, actual native Linux x64, Rust 1.100.1,
Python 3.11+ and an already available locked Cargo dependency cache. For an
extracted reviewed `git archive --format=zip COMMIT` additionally supply
`--source-archive SOURCE.zip --archive-sha256 ARCHIVE_SHA256`; the script
checks the commit marker, engine input set and exact member bytes. Build is
locked/offline. It stages a verified ELF, complete locked notices and a
portable tar.gz preserving executable mode. A fresh extract actually runs
doctor and the independent mini timeline with no Rust or Node on PATH.
`--live` optionally attempts the real private sandboxed demo on an appropriate
non-root host; a missing browser or refused launch is reported separately,
not counted as a live pass. No publish or CI changes. See [Linux portable guide](portable-linux.md).

Cross-platform native identity is the SHA-256 of ordinal-sorted UTF-8
`relative/path SHA256` lines (LF), covering Cargo.toml, Cargo.lock and all src
files. The old Windows `engineSourceSha256` used a culture-aware sort; retain
it for historical candidate compatibility. New Windows receipts also carry
`engineSourceSha256Ordinal`, which is comparable to the identical Linux
ordinal field. Compare those fields, not two unrelated binary hashes.

The independent Linux attempt on source commit `b3f64b8` could not even stage
the reviewed source archive because the available execution environment
was read-only. No new Linux archive, build, offline package smoke or live
browser result was produced; the recipe above remains unqualified until a
writable Linux environment is available. Earlier narrow Linux live CI applies
to its earlier source snapshots, not the later package or engine.

## Exact published Alpha-3 hosted CI (2027-01-02 UTC)

The automatic workflows for published commit a13d42f63e0421e4e7944e1a094217a83c8e0132 completed. [Native/offline run 53249609629](https://github.com/aquaori/TraceGlint/actions/runs/53249609629) passed Windows x64, Linux x64 and macOS ARM64 (format/lint/tests, locked native build and independent offline timeline). [Live run 53249609630](https://github.com/aquaori/TraceGlint/actions/runs/53249609630) passed the Linux x64 real disposable-browser demo using Chrome 158.0.8127.88. Job [164903601472](https://github.com/aquaori/TraceGlint/actions/runs/53249609630/job/164903601472) reported ELF 4,443,936 bytes, SHA-256 8db7c23677c346ff19b372160076453bd30fda8ff8eadefe716c00c97eaff9b8, real 409 then 204 with independent persisted/reloaded record, startup refusal and abrupt cleanup.

macOS ARM64 native/offline passed, but its real live job [164903601317](https://github.com/aquaori/TraceGlint/actions/runs/53249609630/job/164903601317) again failed at native TIMEOUT phase=navigate; readinessLoads=0, fixtureAccepts=3, fixtureIoErrors=3, fixtureReceived=0, fixtureReadTimeouts=3, fixtureEof=0, fixtureMalformed=0, fixtureOtherRequest=0, navigation=not-reported. This reproduces the prior read-timeout/no-request condition without establishing cause; no security flags were weakened, no new retry or CI modification was made. Linux CI demonstrates a bounded live smoke on exact Alpha-3 source, not an independently verified Linux portable package or all live capabilities. macOS remains native/offline only for the actual qualification.
