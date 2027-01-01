# Runs the real native CLI against an independently hand-computed small timeline.
# No live browser, installation, external service, raw capture or global changes.
[CmdletBinding()]param(
  [Parameter(Mandatory)][string]$Binary,
  [Parameter(Mandatory)][string]$ExpectedVersion,
  [Parameter(Mandatory)][ValidateSet('windows','linux','macos')][string]$ExpectedOs,
  [Parameter(Mandatory)][ValidateSet('x86_64','aarch64')][string]$ExpectedArch
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$exe=(Resolve-Path -LiteralPath $Binary).Path
$size=(Get-Item -LiteralPath $exe).Length
if ($size -le 0 -or $size -ge 10000000) { throw 'Native executable outside size budget' }
function Check-Cli([string[]]$Arguments) {
  $result=& $exe @Arguments
  if ($LASTEXITCODE) { throw "Native CLI failed: $($Arguments[0])" }
  $value=$result | ConvertFrom-Json -Depth 100
  if ($value.status -ne 'ok') { throw "Expected successful JSON: $($Arguments[0])" }
  $value
}
$version=Check-Cli @('--version')
if ($version.version -cne $ExpectedVersion) { throw 'Runtime version does not match package' }
$doctor=Check-Cli @('doctor')
$hash=(Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant()
if ($doctor.version -cne $ExpectedVersion -or $doctor.schema -cne 'traceglint.doctor.v1' -or
    $doctor.platform.os -cne $ExpectedOs -or $doctor.platform.arch -cne $ExpectedArch -or
    $doctor.binary.bytes -ne $size -or $doctor.binary.sha256 -cne $hash -or
    $doctor.sessionInspected -ne $false -or $doctor.externalNetworkUsed -ne $false -or
    $doctor.chrome.launchTested -ne $false) { throw 'Standalone doctor does not match local independent facts' }
$fixture=Join-Path $root 'examples/mini-timeline.json'
$index=Check-Cli @('trace-index',$fixture)
if ($index.recordCount -ne 6 -or $index.eligibleThreadCount -ne 2 -or $index.unusableRecordCount -ne 0) {
  throw 'Timeline index does not match fixture facts'
}
$window=Check-Cli @('trace-window',$fixture,'1','7','1000','1100')
$task=@($window.instrumentedCost|Where-Object type -eq 'RunTask')
if ($window.thread.pid -ne 1 -or $window.thread.tid -ne 7 -or
    $window.observedInstrumentedWallUnionUs -ne 80 -or $task.Count -ne 1 -or
    $task[0].instrumentedSelfUs -ne 45 -or $window.trackBoundaryGaps -ne 0) {
  throw 'Timeline result does not match independently known geometry'
}
[ordered]@{status='ok';version=$version.version;platform=$doctor.platform;bytes=$size;sha256=$hash;
  timeline=[ordered]@{records=$index.recordCount;wallUnionUs=$window.observedInstrumentedWallUnionUs;runTaskSelfUs=$task[0].instrumentedSelfUs};
  scope='native build and offline execution only; no live Chromium qualification'} | ConvertTo-Json -Depth 6
