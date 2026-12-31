# Condense only old synthetic lab trace/heap captures before final alpha qualification.
# Defaults to a dry run. Verifies every file in full both before and after packing.
[CmdletBinding()]param([switch]$Apply,[string]$SupersededSuite)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path;$out=(Resolve-Path (Join-Path $root 'output')).Path
if($out -ne (Join-Path $root 'output') -or !(Test-Path -LiteralPath (Join-Path $root 'lab/m4-suite.ts'))){throw 'Unexpected workspace'}
if((Get-Item -LiteralPath $out).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked output not eligible'}
$patterns=@('^m4-heap-(cache|listeners)-(?<t>\d{13})-(r[123]|released|debugHeld)\.heapsnapshot$','^m4-resource-(?<t>\d{13})\.heapsnapshot$','^m4-(control|fast|slow)-(?<t>\d{13})\.trace\.json$','^m4-resource-(?<t>\d{13})\.trace\.json$')
$refs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
$scope='synthetic M4 lab captures before first final alpha run; alpha raws and evidence reports unaffected'
if($SupersededSuite){
 if($SupersededSuite -cnotmatch '^m4-suite-[0-9]{13}\.json$'){throw 'Expected an M4 suite receipt basename'}
 $suiteFile=Get-Item -LiteralPath (Join-Path $out $SupersededSuite)
 if($suiteFile.DirectoryName -ne $out -or $suiteFile.Attributes -band [IO.FileAttributes]::ReparsePoint -or $suiteFile.Length -gt 65536){throw 'Invalid suite receipt'}
 $latest=Get-ChildItem -LiteralPath $out -Filter 'm4-suite-*.json' -File|Where-Object {$_.Name -cmatch '^m4-suite-[0-9]{13}\.json$'}|Sort-Object Name -Descending|Select-Object -First 1
 $suite=Get-Content -Raw -LiteralPath $suiteFile.FullName|ConvertFrom-Json
 if(!$latest -or $latest.Name -eq $suiteFile.Name -or $suite.sha256 -eq '7410619def5003b09d08c861d96713cf792b8754192e6c9ae56a98258e9b0206'){throw 'Published alpha and most recent trial must stay hot'}
 foreach($card in $suite.evidence){if($card.file -cnotmatch '^m4-(trace|heap|capture-resource|memory)-[0-9]{13}\.json$'){throw 'Invalid synthetic suite card'}
  $c=Get-Item -LiteralPath (Join-Path $out $card.file);if($c.DirectoryName -ne $out -or $c.Attributes -band [IO.FileAttributes]::ReparsePoint -or $c.Length -gt 2097152){throw 'Invalid card path'}
  $raw=Get-Content -Raw -LiteralPath $c.FullName;if(($raw|ConvertFrom-Json).sha256 -ne $suite.sha256){throw 'Receipt and card binary identities differ'}
  foreach($m in [regex]::Matches($raw,'m4-[a-z0-9-]+\.(?:heapsnapshot|trace\.json)')){[void]$refs.Add($m.Value)}
 }
 $scope='fully restorable synthetic raw captures explicitly referenced by superseded '+$SupersededSuite+'; all receipts, alpha raws and newest raws remain hot'
}
$items=@(foreach($f in Get-ChildItem -LiteralPath $out -File -Force){
 foreach($pat in $patterns){if($f.Name -cmatch $pat -and ($(if($SupersededSuite){$refs.Contains($f.Name)}else{[long]$Matches.t -lt 1798712000000})) -and $f.Length -gt 0){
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
$report=[ordered]@{utc=[datetimeoffset]::UtcNow.ToString('o');archive=[IO.Path]::GetFileName($zip);sha256=(Get-FileHash -LiteralPath $zip).Hash.ToLowerInvariant();count=$items.Count;archivesOriginalBytes=$bytes;zipBytes=$zbytes;netLogicalSavings=$bytes-$zbytes;verifiedAllDecompressed=$true;scope=$scope;restore='Extract individual named entries to output only when absent; MANIFEST.json records original sizes/SHA256.'}
[IO.File]::WriteAllText((Join-Path $out ('cold-report-'+[datetimeoffset]::UtcNow.ToUnixTimeMilliseconds()+'.json')),($report|ConvertTo-Json));$report|ConvertTo-Json
