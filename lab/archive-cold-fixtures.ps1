# Condense only old synthetic lab trace/heap captures before final alpha qualification.
# Defaults to a dry run. Verifies every file in full both before and after packing.
[CmdletBinding()]param([switch]$Apply)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path;$out=(Resolve-Path (Join-Path $root 'output')).Path
if($out -ne (Join-Path $root 'output') -or !(Test-Path -LiteralPath (Join-Path $root 'lab/m4-suite.ts'))){throw 'Unexpected workspace'}
if((Get-Item -LiteralPath $out).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked output not eligible'}
$patterns=@('^m4-heap-(cache|listeners)-(?<t>\d{13})-(r[123]|released|debugHeld)\.heapsnapshot$','^m4-resource-(?<t>\d{13})\.heapsnapshot$','^m4-(control|fast|slow)-(?<t>\d{13})\.trace\.json$','^m4-resource-(?<t>\d{13})\.trace\.json$')
$items=@(foreach($f in Get-ChildItem -LiteralPath $out -File -Force){
 foreach($pat in $patterns){if($f.Name -cmatch $pat -and [long]$Matches.t -lt 1798712000000 -and $f.Length -gt 0){
 if($f.DirectoryName -ne $out -or $f.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected candidate'}
 [pscustomobject]@{name=$f.Name;bytes=$f.Length;sha256=(Get-FileHash -LiteralPath $f.FullName).Hash.ToLowerInvariant()};break}}
})
$bytes=[long](($items|Measure-Object bytes -Sum).Sum)
if(!$Apply -or !$items.Count){[pscustomobject]@{apply=[bool]$Apply;count=$items.Count;eligibleLogicalBytes=$bytes};return}
$zip=Join-Path $out ('cold-synthetic-m4-'+[datetimeoffset]::UtcNow.ToUnixTimeMilliseconds()+'.zip')
$z=[IO.Compression.ZipFile]::Open($zip,[IO.Compression.ZipArchiveMode]::Create)
try{
 foreach($r in $items){$src=Join-Path $out $r.name;[void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z,$src,$r.name,[IO.Compression.CompressionLevel]::Optimal)}
 $e=$z.CreateEntry('MANIFEST.json');$stream=$e.Open();try{$j=[Text.Encoding]::UTF8.GetBytes(($items|ConvertTo-Json -Depth 3 -AsArray));$stream.Write($j,0,$j.Length)}finally{$stream.Dispose()}
}finally{$z.Dispose()}
$open=[IO.Compression.ZipFile]::OpenRead($zip)
try{if($open.Entries.Count -ne $items.Count+1){throw 'Unexpected archive entries'};foreach($r in $items){
 $entry=$open.GetEntry($r.name);if(!$entry -or $entry.Length -ne $r.bytes){throw 'Archive length mismatch, preserve originals'}
 $s=$entry.Open();try{$h=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($s)).ToLowerInvariant()}finally{$s.Dispose()}
 if($h -ne $r.sha256){throw 'Full entry hash mismatch, preserve originals'}
 $src=(Get-Item -LiteralPath (Join-Path $out $r.name)).FullName;if([IO.Path]::GetDirectoryName($src) -ne $out -or (Get-Item -LiteralPath $src).Attributes -band [IO.FileAttributes]::ReparsePoint -or (Get-FileHash -LiteralPath $src).Hash -ne $r.sha256){throw 'Source changed, preserve originals'}
}}finally{$open.Dispose()}
foreach($r in $items){$src=(Resolve-Path -LiteralPath (Join-Path $out $r.name)).Path;if([IO.Path]::GetDirectoryName($src) -ne $out -or (Get-Item -LiteralPath $src).Attributes -band [IO.FileAttributes]::ReparsePoint -or (Get-FileHash -LiteralPath $src).Hash -ne $r.sha256){throw 'Source changed during cleanup'};Remove-Item -LiteralPath $src -Force}
$zbytes=(Get-Item -LiteralPath $zip).Length
$report=[ordered]@{utc=[datetimeoffset]::UtcNow.ToString('o');archive=[IO.Path]::GetFileName($zip);sha256=(Get-FileHash -LiteralPath $zip).Hash.ToLowerInvariant();count=$items.Count;archivesOriginalBytes=$bytes;zipBytes=$zbytes;netLogicalSavings=$bytes-$zbytes;verifiedAllDecompressed=$true;scope='synthetic M4 lab captures before first final alpha run; alpha raws and evidence reports unaffected';restore='Extract individual named entries to output only when absent; MANIFEST.json records original sizes/SHA256.'}
[IO.File]::WriteAllText((Join-Path $out ('cold-report-'+[datetimeoffset]::UtcNow.ToUnixTimeMilliseconds()+'.json')),($report|ConvertTo-Json));$report|ConvertTo-Json
