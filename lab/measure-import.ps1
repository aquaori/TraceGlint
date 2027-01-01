# Measures only the child CLI that imports an explicitly selected fixture.
[CmdletBinding()]param([Parameter(Mandatory)][string]$Binary,[Parameter(Mandatory)][string]$InputFile,[ValidateSet('trace','heap','stream-trace','heap-census','heap-cut','stream-cpu','stream-hotspots')][string]$Kind,[int]$EndUs,[ValidatePattern('^[A-Za-z0-9_$]{1,64}$')][string]$ClassName='Selected')
$ErrorActionPreference='Stop'
# Query process memory counters directly to avoid timing dominated by the
# PowerShell Process.Refresh pipeline on a short import. Keep own process handle.
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.Threading;
public static class OwnedImportMeter {
 [StructLayout(LayoutKind.Sequential)] struct Counters {
   public uint cb, faults; public UIntPtr peakWs,ws,peakPaged,paged,peakNonPaged,nonPaged,pageFile,peakPageFile,priv;
 }
 [DllImport("psapi.dll", SetLastError=true)] static extern bool GetProcessMemoryInfo(IntPtr process,out Counters c,uint size);
 public static long[] Observe(Process p,bool large){
   long ws=0,priv=0,osPeak=0,peakCommit=0,n=0;
   var size=(uint)Marshal.SizeOf<Counters>();var handle=p.Handle;var watch=Stopwatch.StartNew();
   while(true){
     Counters c;if(GetProcessMemoryInfo(handle,out c,size)){ws=Math.Max(ws,(long)c.ws.ToUInt64());priv=Math.Max(priv,(long)c.priv.ToUInt64());osPeak=Math.Max(osPeak,(long)c.peakWs.ToUInt64());peakCommit=Math.Max(peakCommit,(long)c.peakPageFile.ToUInt64());n++;}
     if(p.HasExited)break;
     if(watch.ElapsedMilliseconds>(large?240000:60000)){p.Kill();throw new TimeoutException();}
     if(large)Thread.Sleep(4);else Thread.SpinWait(300);
   }
   return new[]{ws,priv,osPeak,peakCommit,n};
 }
}
"@
$si=[Diagnostics.ProcessStartInfo]::new()
$si.FileName=(Resolve-Path -LiteralPath $Binary).Path
$si.UseShellExecute=$false;$si.CreateNoWindow=$true
$si.RedirectStandardOutput=$true;$si.RedirectStandardError=$true
$argv=switch($Kind){'trace' {@('trace-window',$InputFile,'7','9','0',[string]$EndUs)} 'stream-trace' {@('trace-slice',$InputFile,'7','9','0',[string]$EndUs)} 'stream-cpu'{@('trace-cpu',$InputFile,'7','9','0xabc','0',[string]$EndUs,'--symbol','update')} 'stream-hotspots'{@('trace-cpu',$InputFile,'7','9','0xabc','0',[string]$EndUs,'--hotspots')} 'heap-cut'{@('heap-class-cut',$InputFile,'--class',$ClassName,'--memory-mib','320')} 'heap-census'{@('heap-census',$InputFile,'--class',$ClassName)} default{@('heap-inspect',$InputFile,'--class',$ClassName)}}
foreach($a in $argv){$si.ArgumentList.Add($a)}
$p=[Diagnostics.Process]::new();$p.StartInfo=$si
try{
 $tm=[Diagnostics.Stopwatch]::StartNew();if(!$p.Start()){throw 'CLI not started'}
 $out=$p.StandardOutput.ReadToEndAsync();$err=$p.StandardError.ReadToEndAsync()
 $sample=[OwnedImportMeter]::Observe($p,($Kind -in @('heap-census','heap-cut','stream-trace','stream-cpu','stream-hotspots')));$ws,$pb,$peak,$peakCommit,$n=$sample
 $p.WaitForExit();$raw=$out.GetAwaiter().GetResult();[void]$err.GetAwaiter().GetResult()
 if($p.ExitCode -ne 0 -or $n -lt 1 -or $peak -le 0){throw "Import failed or no valid samples: exit $($p.ExitCode)"}
 [ordered]@{data=($raw|ConvertFrom-Json);ms=$tm.Elapsed.TotalMilliseconds;samples=$n;sampledWorkingSetBytes=$ws;sampledPrivateBytes=$pb;observedOSPeakWorkingSetBytes=$peak;osReportedPeakCommitBytes=$peakCommit}|ConvertTo-Json -Depth 12 -Compress
}finally{$p.Dispose()}
