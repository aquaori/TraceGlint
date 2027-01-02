# TraceGlint v0.1.0-alpha-4

This experimental Windows x64 release focuses on helping an Agent get the
evidence it needs in fewer round trips, with the same explicit authorization
and unknown/partial semantics. It supersedes no old tags or checksums.

## What's new

- **One structured sealed query:** ask up to four scoped metadata questions
  using `traceglint_query` (count, bounded rows, first or group). A later
  filter can reference a scalar explicitly selected by an earlier first
  query in the same call. It compiles to the existing typed Glint IR; no
  additional capture, browser action or value authorization is implied.
  Exact source-specific fields, concise hints and visible limits make the
  same workflow easier to discover. Glint remains optional for simple tasks.
- **Safer error-relevant evidence:** a separate, explicit short capture
  grant can expose a specific error-related header-name fact and approved
  field/Console fragments from the selected isolated page. No blanket
  header/message capture or credential disclosure, and no inference of
  business success from a successful transport. [Authorized error context](agent-entry.md#explicit-error-context-post-alpha-3-development).
- **Bounded trace batches:** one previously granted, pinned immutable trace
  can answer one to six already known windows in one request, or adaptive
  queries individually. The timeline-only reader supports larger ignored
  Chromium source-rundown strings inside the existing 512 KiB record cap;
  the prior CPU/other reader limits are unchanged. Instrumented wall spans
  are not CPU samples. [Large-file guide](large-imports.md).
- **Thin local SDK and native MCP:** old entry points and their permission
  model remain compatible. The private SDK and Node adapter source use the
  Alpha-4 version label; there is no npm registry publication. Local offline
  installation rehearsals use checksummed native packages.

## Get started

Use the release's checksum manifest to verify the Windows portable ZIP or
unpack the reviewed source ZIP. The executable is unsigned; this checksum
verifies content against the release manifest, not a code-signing identity.
No installer, Rust, Node or npm is needed for the portable CLI.

Open PowerShell in the extracted folder:

```powershell
.\traceglint.exe doctor
.\traceglint.exe demo
```

The demo owns its disposable local browser, performs an actual failed then
successful save and independently verifies persistence and reload. It
cleans up only that owned browser and profile. It does not need a signed-in
browser, private project or AI service. [Portable guide](portable-windows.md),
[Agent entry](agent-entry.md), [native MCP](native-mcp.md),
[Glint quickstart](glint-quickstart.md), [product scope](current-product-scope.md).

## Actual Agent study, with limitations

The [full actual model-token report](actual-token-evaluation.md) contains 30
scored arms of matched, exploratory read-only diagnosis with real Codex usage
and independently checked application/trace evidence. It includes negative,
near-parity and unequal-correctness outcomes and the initial incomplete
repair attempts. Selected positive pairs in the Alpha-4 development cycle:

| Task, equally correct within each pair | TraceGlint tokens / time | Comparison tokens / time |
| --- | ---: | ---: |
| 384 actual local dashboard requests, 8/8 checks | 63,722 / 23.504s | 108,594 / 27.384s |
| Real isolated Aevia two-client collaboration, 11/11 checks | 106,593 / 31.599s | 226,267 / 45.691s |
| Real upstream 640-item TodoMVC performance trace, 16/16 checks | 100,102 / 26.250s | 334,533 / 74.342s |

The same model and stated task authorization were used within each pair.
The actual official Chrome DevTools MCP arm could use its normal permitted
tools; the real Aevia and TodoMVC pairs also supplied the same nonaggregated,
authorized raw metadata fallback to either arm. In TodoMVC the comparison
agent chose the official recording summary and shared raw-span requests;
the other agent chose one native catalog and one batch. These results do
not measure every tool's best possible workflow. Actual code-repair and
offline generic-script model-token attempts were blocked by the applicable
write/read policy, not bypassed or counted as completed comparisons. Do not
infer full-repair, Python token, general competitor or universal performance
superiority. Previous independent large-file time and memory studies are
separate from actual model-usage studies. The exact study receipts identify
development builds; the actual tagged release is independently built and
qualified, not falsely described as a rerun of every model benchmark.

## Qualification and platform scope

The exact tagged checksum manifest and release notes identify the Windows
x64 MSVC source/executable/archives and build identity. The release gate uses
locked Rust sources, independent offline byte-identical reconstruction, a
fresh portable directory with no Rust/Node on the native process PATH,
actual browser and offline evidence, both supported native MCP protocol
revisions, and offline-installed SDK/CLI paths. The release is Windows x64
qualified only. Prior exact Alpha-3 hosted Linux x64 and macOS ARM64 native
checks and the narrow Linux live smoke are historical evidence, not
Alpha-4 platform certification. macOS live navigation remains unqualified.
No Linux/macOS portable release asset or npm publication is supplied.

Use short selective captures and your own dedicated test page. Raw profiles
and actual diagnostic values need separate authorization. A partial result
does not establish absence, and an observed status does not prove the
application outcome. Read the [build and test notes](build-and-test.md)
and [release validation procedure](release-validation.md) for the scope of
qualified evidence.
