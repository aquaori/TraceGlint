# Import-only resource screen. Observe only the child process handle we create.
# NOT the resident daemon or Chromium renderer, and not a native DevTools comparison.
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$binary=if($env:TRACEGLINT_BIN){(Resolve-Path -LiteralPath $env:TRACEGLINT_BIN).Path}else{Join-Path $root 'target/release/traceglint.exe'}
$out=Join-Path $root 'output'
$tf=Get-ChildItem -LiteralPath $out -Filter 'm4-*.trace.json' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$hf=Get-ChildItem -LiteralPath $out -Filter 'm4-heap-listeners*-released.heapsnapshot' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if(!$tf -or !$hf){throw 'Run M4 Chrome recording fixtures first.'}
function Measure-Child([string]$label,[string[]]$argv){
 $si=[Diagnostics.ProcessStartInfo]::new();$si.FileName=$binary;$si.WorkingDirectory=$root;$si.UseShellExecute=$false;$si.CreateNoWindow=$true;$si.RedirectStandardOutput=$true;$si.RedirectStandardError=$true
 foreach($arg in $argv){$si.ArgumentList.Add($arg)}
 $p=[Diagnostics.Process]::new();$p.StartInfo=$si;if(!$p.Start()){throw 'child start failed'}
 $stdout=$p.StandardOutput.ReadToEndAsync();$stderr=$p.StandardError.ReadToEndAsync()
 $maxWs=0L;$maxPrivate=0L;$osPeak=0L;$samples=0;$w=[Diagnostics.Stopwatch]::StartNew()
 try{
 while(!$p.HasExited){try{$p.Refresh();$maxWs=[Math]::Max($maxWs,$p.WorkingSet64);$maxPrivate=[Math]::Max($maxPrivate,$p.PrivateMemorySize64);$osPeak=[Math]::Max($osPeak,$p.PeakWorkingSet64);$samples++} catch [System.InvalidOperationException]{};if($w.Elapsed.TotalSeconds -gt 25){$p.Kill();throw 'scoped import timed out'};[Threading.Thread]::SpinWait(35)}
 $p.WaitForExit();$text=$stdout.GetAwaiter().GetResult();$err=$stderr.GetAwaiter().GetResult()
 if($p.ExitCode -ne 0 -or $samples -lt 1 -or $osPeak -le 0){throw "Invalid import sample: $($p.ExitCode) $err"}
 [void]($text|ConvertFrom-Json)
 return [PSCustomObject]@{case=$label;ms=$w.Elapsed.TotalMilliseconds;samples=$samples;sampledMaxWorkingSetBytes=$maxWs;sampledMaxPrivateBytes=$maxPrivate;highestObservedOSPeakWorkingSetBytes=$osPeak;retainedAfterExit='process exited'}
 }finally{$p.Dispose()}
}
$idx=(& $binary trace-index $tf.FullName | ConvertFrom-Json)
$a=$idx.optInMarks|Where-Object name -eq 'tg.window.start'|Select-Object -First 1;$b=$idx.optInMarks|Where-Object name -eq 'tg.window.end'|Select-Object -First 1
if(!$a -or !$b){throw 'Missing fixture window'}
$rows=@(foreach($mode in @('trace','heap','heap','trace')){if($mode -eq 'trace'){Measure-Child $mode @('trace-window',$tf.FullName,"$($a.pid)","$($a.tid)","$($a.us)","$($b.us)",'--symbol','mainHot')}else{Measure-Child $mode @('heap-inspect',$hf.FullName,'--class','DiagnosticRow')}})
$sha=(Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash.ToLowerInvariant()
$report=[ordered]@{utc=[DateTimeOffset]::UtcNow.ToString('o');sha256=$sha;bytes=(Get-Item -LiteralPath $binary).Length;traceBytes=$tf.Length;heapBytes=$hf.Length;sampling="PowerShell refresh loop; short SpinWait, no fixed frequency";rows=$rows;limits='Short-lived offline import process only. Observed peaks can underestimate true instantaneous private peak; no independent native DevTools performance comparison.'}
$dest=Join-Path $out ('m4-memory-'+[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()+'.json')
$f=[IO.File]::Open($dest,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);try{$bytes=[Text.UTF8Encoding]::new($false).GetBytes(($report|ConvertTo-Json -Depth 8));$f.Write($bytes,0,$bytes.Length)}finally{$f.Dispose()}
$dest
$rows|Format-Table
