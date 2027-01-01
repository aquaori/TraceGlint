# Native npm packaging rehearsal (unpublished)

The thin `traceglint-local-cli` preview selects an independently pinned native Rust executable from exact-version optional platform packages. The current local v2 rehearsal contains only the actually exercised Windows x64 target. Package names are private local previews, not registry claims. Each wrapper's own `native-target.json` pins the binary's release identity, OS/architecture, byte length and SHA-256, independently of the native dependency's metadata. The native package contains its original MIT LICENSE and locked dependency notices. No lifecycle scripts, network fallback, mandatory download, PATH lookup or global install. Missing platform/package, invalid file or digest mismatch fails explicitly. The CLI forwards argv directly to the native child without a shell. Its Node shim exists only until a foreground command returns; use the portable executable or SDK's verified native path for repeated calls to avoid extra shim startup/memory. OS permissions must protect the installation: the digest check is not a signature, a registry trust proof, or protection against a same-user concurrent file replacement.

## Rehearse locally

From the source checkout, run these with PowerShell 7 and Node >=22; both modes only stage and install local tarballs.

```powershell
# Historical fixed published alpha, not latest development code.
pwsh -File lab/m6-native-npm.ps1 -PortableRoot <extracted-official-alpha-path> -Live

# Current independently identified local candidate, not a publication.
pwsh -File lab/release-build.ps1 -Offline
pwsh -File lab/bundle-release.ps1
pwsh -File lab/m6-native-npm.ps1 -CandidateRoot <reported-local-release-directory> -Live
```

The candidate path must be an explicit verified local release staging directory. The script checks its portable ZIP hash and native, license and notice members against the extracted files, uses a digest-derived preview package version rather than silently reusing the alpha identity, and checks the resulting tarball integrities. It tests an isolated install directory with spaces, its actual Windows npm bin and local npm exec, optional-package omission, simulated unsupported platform, same-length modified-binary refusal, and (with -Live) an actual Chromium save/HTTP observation/reload using the installed CLI and separately installed SDK. It prunes generated unpacked duplicate copies and retains small receipts and tested packages. No registry upload or name reservation occurs.

For the tested local install, a user can run `npm exec --offline --no -- traceglint --version` from the installed consumer, or invoke `node_modules/.bin/traceglint.cmd`. Programmatic consumers can use:

```ts
import { nativeBinaryPath, nativeRelease } from "traceglint-local-cli"
import { openEvidenceReader } from "traceglint-evidence-sdk"
const executable = await nativeBinaryPath()
if (!nativeRelease.available) throw new Error("No qualified platform package")
const reader = await openEvidenceReader({
  executable, sha256: nativeRelease.sha256,
  session: operatorProvidedSession, runs: [operatorSealedRun],
})
// Reader authority remains scoped by the operator.
reader.close()
```

## Additional platform preparation

The native engine uses Cargo's locked dependency graph and isolates the Windows-specific dependency in a target section. A later Linux/macOS candidate must build and actually test on the target platform with its own compatible browser, binary name, executable permissions, platform package and independent pinned identity. First qualify Rust format, locked build/test/Clippy, CLI attach/detach/recovery, runtime resource measurements and browser/profile security, then perform the same clean offline install/hash/refusal and SDK integration checks. Do not merely copy a Windows executable, re-label it, assume cross-compilation qualifies a platform, or silently download an unsupported package. No Linux/macOS package or passing CI/platform evidence is claimed by this Windows rehearsal.

## V2 local identity and installed SDK launch

Current candidate packaging emits a strict v2 manifest when the native engine
source commit and path-free release build receipt are available. It binds
the preview version, release identity, exact verified native **engine**
source commit, and independently checked native SHA-256/byte length to
fixed platform keys. The wrapper accepts only win32-x64, linux-x64 and
darwin-arm64, their fixed package names and binary basenames. A manifest
may contain a subset of genuinely qualified targets. Missing platform or
dependency refuses without lookup/download; on Unix the binary must also
be executable, without automatically changing permissions. The manifest
does not allow arbitrary filesystem paths, package names, architectures
or URL overrides. A selected target is pinned metadata, not a promise that
its optional dependency is installed; always call nativeBinaryPath first.
The unavailable metadata form has available:false and null bytes/digest.

The fixed historical alpha's exact legacy pin remains unchanged. A local
Git-less build without an independently identified commit is not a v2
provenance demonstration; it can use the prior exact legacy local-preview
pin after the usual archive and binary checks. Do not fill in a fictional
commit or add a simulated native package. The build receipt hashes exact
Cargo.toml, Cargo.lock and the native src tree before and after the locked
path-remapped build, identifies a clean native Git source commit if
available, and binds those to the actual binary hash. Packaging compares
that receipt to the staged source and executable. These are local integrity
and provenance links, not signatures or cryptographic registry attestation.

Actual local Windows x64 candidate, native engine source
c4fd04a5d27a063909c319596ab010c04b477744, engine source digest
9d83c3c7c0187daf559a5fb492a8cb8df188ac544c721d99f1cac0246c28eb4d
(46 files). Locked path-remapped executable
177d359d02bb7b10e5a48d068347451905d76483b5f3e771109b7d90531b5a71,
4,031,488 B (4.031 MB / 3.845 MiB). Checked source ZIP 248 files and portable
ZIP 16 files, 65 locked dependency license declarations, ASCII/UTF-16 path
scan passed. Local preview version 0.1.0-dev.b177d359d02bb. Actual verified
local tarballs: native 1,645,002 B, wrapper 5,185 B, typed SDK 29,422 B. The
native tar contains only the native executable, MIT license, locked dependency
notices and manifest; exact optional dependency is installed offline, no
lifecycle hooks, no registry use. Actual installed Windows bin and npm exec,
real local 204 observation and independent server/UI reload, installed SDK
reader, missing optional dependency, same-length modified binary and
unsupported platform all passed. The historical original alpha binary
SHA 7410619def5003b09d08c861d96713cf792b8754192e6c9ae56a98258e9b0206
(2,272,768 B) also passed a separate real offline Windows install and
installed reader/browser check under the new resolver, with its old exact
legacy pin. No historical release tag was changed.

A separate fresh consumer installed the same three verified v2 tarballs,
compiled a TypeScript import of the actual installed wrapper and SDK, then
used the **installed** launchTestPage via its native path/digest to own a
real isolated page, without manual session or bind setup. An independent
driver performed a real 204 Save; one attempted write, one stored record,
and reload showing one were confirmed. Its network-only sealed summary
contained one request and explicitly unobserved Console; native owner
and capture cleanup confirmed, endpoint unreachable after close.
See lab/m44-installed-sdk.ts (test uses local previously verified tarballs,
not npm registry names). Temporary consumers removed after verification.

The 15 isolated manifest selection/refusal cases in lab/m44-native-targets.ts
include simulated fixed Linux/macOS metadata, absent qualified target,
unknown architecture, invalid package name/path/hash/version/commit/size
and unsolicited fields. They use no fake executable and do not establish
Unix runtime or installation behavior. Only the real Windows candidate
has a local platform tarball. Linux/macOS live qualification and their
native artifacts/permission and compatibility tests must precede publishing
those optional packages. No package, name or version has been published.
