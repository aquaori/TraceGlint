# TraceGlint workspace only. Default is a dry run. Never follows links or global caches.
[CmdletBinding()]param([switch]$Apply,[datetimeoffset]$PruneCrateIncrementalBefore=([datetimeoffset]'2026-12-31T10:00:00+00:00'))
$ErrorActionPreference='Stop'
$root=(Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName.TrimEnd('\')
if(!(Test-Path -LiteralPath (Join-Path $root 'Cargo.toml')) -or !(Test-Path -LiteralPath (Join-Path $root 'lab/m5-import.ts'))){throw 'Unexpected workspace'}
function AssertSafe([string]$p){
 $i=Get-Item -LiteralPath $p -Force
 if(!$i.FullName.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Path outside checkout'}
 $q=$i.FullName
 while($q -ne $root){$item=Get-Item -LiteralPath $q -Force;if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Link in candidate path'};$q=(Split-Path -Parent $q)}
}
$plan=[Collections.Generic.List[object]]::new()
function Include([string]$rel,[string]$why){
 $p=Join-Path $root $rel
 if(!(Test-Path -LiteralPath $p)){return};AssertSafe $p
 $it=Get-Item -LiteralPath $p -Force
 if($it.PSIsContainer){$all=@(Get-ChildItem -LiteralPath $p -Force -Recurse);if($all|Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}){throw 'Link in candidate tree'};$bytes=($all|Where-Object {!$_.PSIsContainer}|Measure-Object Length -Sum).Sum}else{$bytes=$it.Length}
 $plan.Add([pscustomobject]@{rel=$rel;bytes=[int64]$bytes;reason=$why;tree=$it.PSIsContainer})
}
if(@(Get-Process -Name 'cargo','rustc' -ErrorAction SilentlyContinue).Count -eq 0){
 $inc=Join-Path $root 'target/debug/incremental'
 if($PruneCrateIncrementalBefore.UtcDateTime -gt [datetime]::UtcNow.AddMinutes(-2)){throw 'Keep a margin after the final build before pruning'}
 if(Test-Path -LiteralPath $inc){
  AssertSafe $inc
  $candidates=@(Get-ChildItem -LiteralPath $inc -Directory|Where-Object {$_.Name -cmatch '^traceglint-[a-z0-9]{13}$'})
  if($PruneCrateIncrementalBefore.UtcDateTime -gt ([datetimeoffset]'2026-12-31T10:00:00+00:00').UtcDateTime -and !($candidates|Where-Object {$_.LastWriteTimeUtc -ge $PruneCrateIncrementalBefore.UtcDateTime})){throw 'No newer crate cache verified; keep existing cache'}
  foreach($d in $candidates){if($d.LastWriteTimeUtc -lt $PruneCrateIncrementalBefore.UtcDateTime){Include ('target/debug/incremental/'+$d.Name) 'superseded project-crate incremental cache; current newer cache and dependency artifacts kept'}}
 }
}
$releases=@('20261231T100547054Z','20261231T100833027Z','20261231T101024573Z')
$current=Join-Path $root 'output/release/20261231T101743260Z/traceglint-windows-x64.zip'
if((Test-Path -LiteralPath $current) -and (Get-FileHash -LiteralPath $current).Hash -eq 'dde288cb5acbf03fe58965ec1a8b66c4b9c85af20def7fd42c968f44ad5e46c6'){
 foreach($n in $releases){Include ('output/release/'+$n) 'superseded generated private packaging candidate, published final retained'}
}
foreach($d in Get-ChildItem -LiteralPath (Join-Path $root 'output') -Directory -Filter 'm5-import-*'){
 $p=Join-Path $d.FullName 'outside-limit.json'
 if($d.Name -cmatch '^m5-import-[A-Za-z0-9]{6}$' -and (Test-Path -LiteralPath $p -PathType Leaf) -and (Get-Item -LiteralPath $p).Length -eq 33554433){Include ('output/'+$d.Name+'/outside-limit.json') 'regenerable zero-size-limit sentinel from m5-import.ts (32 MiB + 1 byte)'}
}
# Completed, synthetic fixture families only; no currently running test is to be pruned.
# Call this step between validation cycles, never while a runner writes these directories.
# Unique files and mismatching bytes are left in place. The newest canonical set is retained.
$activeRunners=@(Get-Process -Name 'traceglint' -ErrorAction SilentlyContinue)
if($activeRunners.Count -eq 0){
 $out=Join-Path $root 'output';$cutoff=[datetime]::UtcNow.AddMinutes(-2)
 foreach($family in @('m5-compiled','m5-import')){
  $dirs=@(Get-ChildItem -LiteralPath $out -Directory -Filter ($family+'-*')|Where-Object {$_.Name -cmatch ('^'+$family+'-[A-Za-z0-9]{6}$')}|Sort-Object CreationTimeUtc -Descending)
  if($dirs.Count -lt 2){continue}
  $canon=$dirs[0].FullName;AssertSafe $canon
  foreach($d in $dirs[1..($dirs.Count-1)]){
   if($d.CreationTimeUtc -gt $cutoff){continue};AssertSafe $d.FullName
   $safe=$true;$items=@(Get-ChildItem -LiteralPath $d.FullName -Recurse -Force)
   if($items|Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}){continue}
   foreach($f in $items|Where-Object {!$_.PSIsContainer}){$rel=[IO.Path]::GetRelativePath($d.FullName,$f.FullName);$other=Join-Path $canon $rel
    if(!(Test-Path -LiteralPath $other -PathType Leaf)){$safe=$false;break};AssertSafe $other
    if((Get-Item -LiteralPath $other).Length -ne $f.Length -or (Get-FileHash -LiteralPath $other).Hash -ne (Get-FileHash -LiteralPath $f.FullName).Hash){$safe=$false;break}
   }
   if($safe){Include ('output/'+$d.Name) ('identical '+$family+' files verified against newest canonical '+$dirs[0].Name)}
  }
 }
 # Keep all verified tarballs and compact ledgers, only remove their recreatable
 # synthetic consumers once both the report and package integrity match.
 foreach($d in Get-ChildItem -LiteralPath $out -Directory -Filter 'm6 SDK consumer *'){
  if($d.Name -cnotmatch '^m6 SDK consumer (?<id>[0-9]{13})$' -or $d.CreationTimeUtc -gt $cutoff){continue}
  $id=$Matches.id;$receipt=Join-Path $out ('m6-npm-'+$id+'.json');$con=Join-Path $d.FullName 'consumer';$pack=Join-Path $d.FullName 'pack'
  if(!(Test-Path -LiteralPath $receipt -PathType Leaf) -or !(Test-Path -LiteralPath $con -PathType Container) -or !(Test-Path -LiteralPath $pack -PathType Container)){continue}
  AssertSafe $receipt;AssertSafe $con;AssertSafe $pack;$doc=Get-Content -Raw -LiteralPath $receipt|ConvertFrom-Json
  $t=@(Get-ChildItem -File -Force -LiteralPath $pack);if($t.Count -ne 1 -or !$doc.offlineInstall -or !$doc.publicTypecheck -or $doc.published -or $doc.package -ne 'traceglint-evidence-sdk'){continue}
  AssertSafe $t[0].FullName;$check='sha512-'+[Convert]::ToBase64String([Security.Cryptography.SHA512]::HashData([IO.File]::ReadAllBytes($t[0].FullName)))
  if($check -ne $doc.integrity){continue}
  $expected=@('consumer.mts','package.json','node_modules/.package-lock.json','node_modules/traceglint-evidence-sdk/LICENSE','node_modules/traceglint-evidence-sdk/README.md','node_modules/traceglint-evidence-sdk/evidence.d.mts','node_modules/traceglint-evidence-sdk/evidence.mjs','node_modules/traceglint-evidence-sdk/package.json')
  $actual=@(Get-ChildItem -File -Force -Recurse -LiteralPath $con|ForEach-Object {$_.FullName.Substring($con.Length+1).Replace('\','/')})
  if(@(Compare-Object ($actual|Sort-Object) ($expected|Sort-Object)).Count -ne 0){continue}
  $fixture=Get-Content -Raw -LiteralPath (Join-Path $con 'package.json')|ConvertFrom-Json
  if($fixture.name -eq 'synthetic-consumer' -and $fixture.private){Include ('output/'+$d.Name+'/consumer') 'completed project-owned temporary SDK consumer; verified tarball and test receipt kept'}
 }
 foreach($family in @('m5-cancel','m5-scale','m6-mcp-case')){
  foreach($d in Get-ChildItem -LiteralPath $out -Directory -Filter ($family+'-*')){
   if($d.Name -cnotmatch ('^'+$family+'-[A-Za-z0-9]{6}$') -or $d.CreationTimeUtc -gt $cutoff){continue}
   AssertSafe $d.FullName;$items=@(Get-ChildItem -LiteralPath $d.FullName -Force)
   if($items.Count -eq 0){Include ('output/'+$d.Name) 'completed empty synthetic test directory'}
   elseif($family -eq 'm5-cancel' -and $items.Count -eq 1 -and !$items[0].PSIsContainer -and $items[0].Length -eq 0 -and $items[0].Name -cmatch '^\.tg-[a-f0-9]{32}\.partial$'){
     Include ('output/'+$d.Name) 'failed historical synthetic cancellation: zero-byte spool; failure evidence retained'
   }
  }
 }
}
function MeasureWorkspace{[int64](Get-ChildItem -LiteralPath $root -File -Recurse -Force|Measure-Object Length -Sum).Sum}
$before=MeasureWorkspace
$removed=[int64]0
if($Apply){foreach($item in $plan){
 $p=(Get-Item -LiteralPath (Join-Path $root $item.rel) -Force).FullName;AssertSafe $p
 if($item.tree){Remove-Item -LiteralPath $p -Recurse -Force -ErrorAction Stop}else{Remove-Item -LiteralPath $p -Force -ErrorAction Stop}
 if(Test-Path -LiteralPath $p){throw 'Candidate not removed'};$removed+=$item.bytes
}}
$report=[ordered]@{utc=[datetimeoffset]::UtcNow.ToString('o');applied=[bool]$Apply;workspaceBeforeLogicalBytes=$before;workspaceAfterLogicalBytes=(MeasureWorkspace);removedLogicalBytes=$removed;items=$plan}
if($Apply){$f=Join-Path $root ('output/prune-generated-'+[datetimeoffset]::UtcNow.ToUnixTimeMilliseconds()+'.json');[IO.File]::WriteAllText($f,($report|ConvertTo-Json -Depth 5));}
$report|ConvertTo-Json -Depth 5
