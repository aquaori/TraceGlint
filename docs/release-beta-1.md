# Beta-1 release scope

`v0.1.0-beta-1` is a Windows x64 prerelease candidate. It keeps the bounded CLI, TypeScript SDK, native MCP and optional Glint interfaces, permissions and observation semantics from Alpha-4. It is not a full Chrome DevTools implementation or a formal stable version.

## Trace compatibility and safe partial evidence

All timeline and sampled CPU readers use the same bounded input admission for Chrome-format Trace Event data. Unused fields (including the large script-source strings in Chrome Source Rundown events) are skipped rather than imported as arbitrary evidence. Retained strings/key tokens remain bounded at 256 KiB, each nested event/record at 512 KiB, JSON depth at 96, and file size at 512 MiB (32 MiB for the fine-detail analysis). Both malformed and oversized input are still refused. This is not an unrestricted trace archive reader and does not disclose raw source or snapshot contents.

`trace-focus recording.trace.json --hotspots` reports a supported observed timeline even if a separately requested CPU profile is missing, ambiguous, damaged or over its separate budget. The result stays partial (exit 5), with the CPU reason and unsupported estimates left null. CPU opt-in labels are not source locations or proof of causation. The underlying raw trace stays private. The existing `trace-window`, `trace-index`, streamed slice, workbench, SDK and authorized native offline MCP query entry points retain their respective scopes.

Structured metadata MCP keeps the same one-to-four-query budget, exact granted field types, prior selected scalar references, partial/unknown handling and denied raw data. Incorrect field-array/sort shapes now provide a short, localized correction; `closedAtMs` and `handshakeStatus` remain observed facts or null rather than inferred booleans. No permissions, capture volume, arbitrary code execution or control access were added.

## Verification scope

The tagged release checksum manifest binds its Windows native executable, source and portable archives; follow [Release verification](release-validation.md) and [build and test](build-and-test.md). The old Alpha-4 labels and measured [actual model-usage study](actual-token-evaluation.md) remain historical facts, not claims that all tests were rerun on this exact tagged version. Model comparisons are scoped observations, include losses and limitations, and do not establish universal speed or token superiority. Actual source-repair and Python model-usage comparisons were subject to platform authorization limitations. No npm publication is implied. Hosted Linux native and limited live smoke and macOS native/offline history are not qualification of independently downloadable Beta-1 packages. macOS live browser qualification remains open.

Use the [Windows guide](portable-windows.md) to verify the downloaded package, then `doctor` and the isolated real `demo`. For a real test app follow the [owned launch workflow](launch.md), or use the [bounded local trace guide](large-imports.md).
