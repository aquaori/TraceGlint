# Native npm packaging rehearsal (unpublished)

The thin `traceglint-local-cli` preview pairs one exact-version optional platform package with one reviewed Rust executable. Windows x64 is the only exercised platform. Package names are private local previews, not registry claims. Each wrapper's own `native-target.json` pins the binary's release identity, OS/architecture, byte length and SHA-256, independently of the native dependency's metadata. The native package contains its original MIT LICENSE and locked dependency notices. No lifecycle scripts, network fallback, mandatory download, PATH lookup or global install. Missing platform/package, invalid file or digest mismatch fails explicitly. The CLI forwards argv directly to the native child without a shell. Its Node shim exists only until a foreground command returns; use the portable executable or SDK's verified native path for repeated calls to avoid extra shim startup/memory. OS permissions must protect the installation: the digest check is not a signature, a registry trust proof, or protection against a same-user concurrent file replacement.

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
const reader = await openEvidenceReader({
  executable, sha256: nativeRelease.sha256,
  session: operatorProvidedSession, runs: [operatorSealedRun],
})
// Reader authority remains scoped by the operator.
reader.close()
```

## Additional platform preparation

The native engine uses Cargo's locked dependency graph and isolates the Windows-specific dependency in a target section. A later Linux/macOS candidate must build and actually test on the target platform with its own compatible browser, binary name, executable permissions, platform package and independent pinned identity. First qualify Rust format, locked build/test/Clippy, CLI attach/detach/recovery, runtime resource measurements and browser/profile security, then perform the same clean offline install/hash/refusal and SDK integration checks. Do not merely copy a Windows executable, re-label it, assume cross-compilation qualifies a platform, or silently download an unsupported package. No Linux/macOS package or passing CI/platform evidence is claimed by this Windows rehearsal.
