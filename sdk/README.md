# TraceGlint evidence reader (local SDK preview)

A dependency-free ESM package with TypeScript declarations. The Rust executable and its existing local daemon perform the queries; JavaScript validates a narrow input/output contract. No copy of the Rust query engine, generic JS evaluation, mutation tool, browser launcher, global install, postinstall script or network download. This is an unpublished developer preview; the package name is local, not an npm registry claim.

```js
import { openEvidenceReader, parseSealedSummary } from 'traceglint-evidence-sdk'
const client = await openEvidenceReader({
  executable: absolutePathToTrustedLocalTraceglint,
  sha256: expectedDigestFromTrustedBuildManifest,
  session: tokenFromYourOwnedRuntime,  // never log or pass to web content
  runs: [baselineRun, candidateRun],  // explicit one to four sealed run IDs
})
try {
  const before = await client.summary(baselineRun)
  const httpErrors = await client.count(candidateRun, {
    source: 'network.requests', where: { field: 'status', op: '>=', value: 400 },
  })
  // No matter how good the counts look, independently check the app postcondition.
  const change = await client.compare(baselineRun, candidateRun)
} finally { client.close() }
```

`parseSealedSummary(jsonText)` accepts a bounded scalar JSON export with schema `traceglint.summary.v1`, preserving partial/unknown states without disclosing extra fields. Parsing does **not** authenticate an artifact. The reader never reopens or creates a browser, never chooses runs dynamically and never forwards raw tool errors to callers; throw conditions use typed `EvidenceError.code`. A closed instance cannot start new reads; already in-flight reads may complete. Count predicates cover the declared subset in `evidence.d.mts`, not arbitrary DSL input. Querying creates bounded cached views in the existing daemon; it does not mutate the tested page. Sequential execution can race a different client's eviction, which is reported as an error.

The v0.1.0-alpha executable supports summary/count. Its summary has no extended capture scope flags: `scope.extended` is `null`, not guessed. Cross-run comparison requires the newer Rust `traceglint.bound-scope.v2` response; the SDK rejects earlier responses rather than endorsing unknown worker-depth or correlation-operation equivalence. The SDK's API restriction is **not** OS-level privilege separation: someone with the original session credential can still invoke other CLI commands. Use trusted local applications with fresh profiles. Provide only an exported, projected summary to an untrusted consumer, never the credential.

**Packaging direction:** a native release is currently selected explicitly by absolute path plus digest. A future runtime npm package can select an exact-version optional platform-specific native package and a small CLI launcher; the JS SDK stays thin and can also use a separately verified binary. No automatic downloading, registry publication, prebuilt package availability or stable API promise here.
