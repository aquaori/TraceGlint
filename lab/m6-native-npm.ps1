# Stage a Windows x64 npm native/wrapper pair, never publish/reserve a name or invoke install hooks.
[CmdletBinding(DefaultParameterSetName='Alpha')]param(
 [Parameter(Mandatory=$true,ParameterSetName='Alpha')][string]$PortableRoot,
 [Parameter(Mandatory=$true,ParameterSetName='Candidate')][string]$CandidateRoot,
 [switch]$Live)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
. (Join-Path $PSScriptRoot 'native-provenance.ps1')
$schemaV2=$false;$engineCommit=$null;$engineDigest=$null
if(!$IsWindows -or [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -ne 'X64'){throw 'Windows x64 pack rehearsal only'}
$alpha=$PSCmdlet.ParameterSetName -eq 'Alpha'
if($alpha){
 $src=(Resolve-Path -LiteralPath $PortableRoot).Path
 $target=Get-Content -LiteralPath (Join-Path $root 'packaging/npm/native-target.json') -Raw|ConvertFrom-Json
 $digest=$target.sha256;$expectedBytes=[int64]$target.bytes;$release=$target.release;$v='0.1.0-dev.0'
}else{
 # Reuse the verified portable bundle and all of its locked dependency notices.
 # Only an explicit, own local candidate can replace the historical alpha pin.
 $candidate=(Resolve-Path -LiteralPath $CandidateRoot).Path
 $releaseRoot=(Resolve-Path -LiteralPath (Join-Path $root 'output/release')).Path
 if([IO.Path]::GetDirectoryName($candidate) -ne $releaseRoot -or [IO.Path]::GetFileName($candidate) -cnotmatch '^\d{8}T\d{9}Z$'){throw 'Expected an explicit locally verified release staging directory'}
 $manifest=Get-Content -LiteralPath (Join-Path $candidate 'SHA256SUMS.json') -Raw | ConvertFrom-Json
 if($manifest.schema -ne 'traceglint.local-release.v1' -or $manifest.platform -ne 'Windows x64 MSVC' -or $manifest.unsigned -ne $true -or $manifest.noticePackages -lt 1){throw 'Unsupported candidate manifest'}
 $digest=$manifest.exe.sha256;$expectedBytes=[int64]$manifest.exe.bytes
 if($digest -cnotmatch '^[a-f0-9]{64}$' -or $expectedBytes -lt 1 -or $expectedBytes -ge 10000000){throw 'Invalid candidate identity'}
 $release='local-candidate-'+$digest.Substring(0,12);$v='0.1.0-dev.b'+$digest.Substring(0,12)
 $src=(Resolve-Path -LiteralPath (Join-Path $candidate 'portable')).Path
 if($manifest.nativeBuild){
  $b=$manifest.nativeBuild
  if($b.schema -ne 'traceglint.native-build.v1' -or $b.platform -ne 'win32-x64' -or $b.nativeSHA256 -cne $digest -or $b.nativeBytes -ne $expectedBytes -or ($null -ne $b.nativeSourceCommit -and $b.nativeSourceCommit -cnotmatch '^[a-f0-9]{40}$') -or $b.engineSourceSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'Candidate v2 needs verified native engine provenance'}
  $sourceZip=Join-Path $candidate 'traceglint-source.zip'
  $sourceRecord=@($manifest.archives|Where-Object file -eq 'traceglint-source.zip')
  if($sourceRecord.Count -ne 1 -or (Get-Item -LiteralPath $sourceZip).Length -ne $sourceRecord[0].bytes -or (Get-FileHash -LiteralPath $sourceZip).Hash -ne $sourceRecord[0].sha256){throw 'Candidate source ZIP differs from verified manifest'}
  $actual=Get-TraceGlintEngineIdentity (Join-Path $candidate 'source')
  if($actual.engineSourceSha256 -cne $b.engineSourceSha256 -or ($b.engineSourceSha256Ordinal -and $actual.engineSourceSha256Ordinal -cne $b.engineSourceSha256Ordinal)){throw 'Candidate engine source digest mismatch'}
  $engineCommit=$b.nativeSourceCommit;$schemaV2=$null -ne $engineCommit;$engineDigest=$b.engineSourceSha256
 }
 $record=@($manifest.archives|Where-Object file -eq 'traceglint-windows-x64.zip')
 $zip=Join-Path $candidate 'traceglint-windows-x64.zip'
 if($record.Count -ne 1 -or (Get-Item -LiteralPath $zip).Length -ne $record[0].bytes -or (Get-FileHash -LiteralPath $zip).Hash -ne $record[0].sha256){throw 'Candidate ZIP differs from its verified manifest'}
 $z=[IO.Compression.ZipFile]::OpenRead($zip)
 try{
  foreach($f in @('traceglint.exe','THIRD-PARTY-NOTICES.txt','LICENSE')){
   $e=$z.GetEntry($f);if(!$e){throw 'Missing verified ZIP member'}
   $s=$e.Open();try{$h=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($s))}finally{$s.Dispose()}
   if($h -ne (Get-FileHash -LiteralPath (Join-Path $src $f)).Hash){throw 'Portable member differs from verified archive'}
  }
 }finally{$z.Dispose()}
}
$bin=Join-Path $src traceglint.exe
if((Get-FileHash -LiteralPath $bin).Hash -ne $digest -or (Get-Item -LiteralPath $bin).Length -ne $expectedBytes -or !(Test-Path -LiteralPath (Join-Path $src 'THIRD-PARTY-NOTICES.txt'))){throw 'Incomplete or mismatched portable input'}
$id=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();$dir=Join-Path $root "output/m6-native-pack-$id";if(Test-Path -LiteralPath $dir){throw 'Do not overwrite'}
$np=Join-Path $dir native;$js=Join-Path $dir wrapper;$use=Join-Path $dir 'consumer with spaces';$minus=Join-Path $dir no-native
foreach($p in @($np,$js,$use,$minus)){[void][IO.Directory]::CreateDirectory($p)}
function Manifest($d,$m){[IO.File]::WriteAllText((Join-Path $d package.json),($m|ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false))}
Manifest $np ([ordered]@{name='traceglint-native-win32-x64';version=$v;private=$true;description='Unpublished Windows x64 native package';os=@('win32');cpu=@('x64');license='MIT';exports=@{'./binary'='./traceglint.exe'};files=@('traceglint.exe','THIRD-PARTY-NOTICES.txt','LICENSE')})
Manifest $js ([ordered]@{name='traceglint-local-cli';version=$v;private=$true;type='module';description='Unpublished Rust CLI launcher';engines=@{node='>=22'};license='MIT';bin=@{traceglint='cli.mjs'};exports=@{'.'=@{types='./resolve.d.mts';import='./resolve.mjs'}};files=@('cli.mjs','resolve.mjs','resolve.d.mts','native-target.json','LICENSE','README.md');optionalDependencies=@{'traceglint-native-win32-x64'=$v}})
foreach($f in @('traceglint.exe','THIRD-PARTY-NOTICES.txt','LICENSE')){Copy-Item -LiteralPath (Join-Path $src $f) -Destination (Join-Path $np $f)}
Copy-Item -LiteralPath (Join-Path $root LICENSE) -Destination (Join-Path $js LICENSE)
foreach($f in @('cli.mjs','resolve.mjs','resolve.d.mts','README.md')){Copy-Item -LiteralPath (Join-Path $root ('packaging/npm/'+$f)) -Destination (Join-Path $js $f)}
$pin=if($schemaV2){[ordered]@{schema='traceglint.native-targets.v2';release=$release;version=$v;commit=$engineCommit;targets=[ordered]@{'win32-x64'=[ordered]@{name='traceglint-native-win32-x64';binary='traceglint.exe';sha256=$digest;bytes=$expectedBytes}}}}else{[ordered]@{release=$release;platform='win32';arch='x64';name='traceglint-native-win32-x64';sha256=$digest;bytes=$expectedBytes}}
[IO.File]::WriteAllText((Join-Path $js 'native-target.json'),($pin|ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false))
$packs=@();foreach($d in @($np,$js)){$raw=(& npm.cmd pack "$d" --offline --ignore-scripts --json --pack-destination "$dir") -join [Environment]::NewLine;if($LASTEXITCODE){throw 'Pack failed'};$packs+=($raw|ConvertFrom-Json)[0]}
$native=Join-Path $dir $packs[0].filename;$wrapper=Join-Path $dir $packs[1].filename
if(@(Compare-Object (@('LICENSE','THIRD-PARTY-NOTICES.txt','package.json','traceglint.exe')|Sort-Object) ($packs[0].files.path|Sort-Object)).Count){throw 'Unexpected native members'}
if(@(Compare-Object (@('LICENSE','README.md','cli.mjs','resolve.mjs','resolve.d.mts','native-target.json','package.json')|Sort-Object) ($packs[1].files.path|Sort-Object)).Count){throw 'Unexpected wrapper members'}
foreach($p in $packs){$tar=Join-Path $dir $p.filename;$actual='sha512-'+[Convert]::ToBase64String([Security.Cryptography.SHA512]::HashData([IO.File]::ReadAllBytes($tar)));if($actual -ne $p.integrity){throw 'Tarball integrity mismatch'}}
foreach($d in @($use,$minus)){Manifest $d @{name='traceglint-local-smoke';version='0.0.0';private=$true;type='module'}}
$localPackages=@($native,$wrapper)
$sdkMeta=$null
if($Live){
 $m=(& npm.cmd pack (Join-Path $root sdk) --offline --ignore-scripts --json --pack-destination "$dir") -join [Environment]::NewLine
 if($LASTEXITCODE){throw 'Local SDK pack failed'};$sdkMeta=($m|ConvertFrom-Json)[0]
 $sdkTar=Join-Path $dir $sdkMeta.filename
 if(('sha512-'+[Convert]::ToBase64String([Security.Cryptography.SHA512]::HashData([IO.File]::ReadAllBytes($sdkTar)))) -ne $sdkMeta.integrity){throw 'SDK tar integrity mismatch'}
 $localPackages+=$sdkTar
}
& npm.cmd install --prefix "$use" --offline --ignore-scripts --no-audit --no-fund --package-lock=false --no-save @localPackages;if($LASTEXITCODE){throw 'Offline pair failed'}
& npm.cmd install --prefix "$minus" --offline --ignore-scripts --no-audit --no-fund --omit=optional --package-lock=false --no-save "$wrapper";if($LASTEXITCODE){throw 'Omitted-platform setup failed'}
$shim=Join-Path $use 'node_modules/.bin/traceglint.cmd'
$caps=(& $shim capabilities) -join [Environment]::NewLine
if($LASTEXITCODE -or ($caps|ConvertFrom-Json).status -ne 'ok' -or (($caps|ConvertFrom-Json).operators -contains 'group') -eq $alpha){throw 'Incorrect alpha/candidate capabilities via installed npm bin'}
# npm exec must use the local shim; prohibit a registry lookup/install.
Push-Location -LiteralPath $use
try{
 $version=(& npm.cmd exec --offline --no -- traceglint --version) -join [Environment]::NewLine
 if($LASTEXITCODE -or ($version|ConvertFrom-Json).status -ne 'ok'){throw 'Local npm exec failed'}
 $unsupported=(& node --input-type=module -e "Object.defineProperty(process,'platform',{value:'linux'});const m=await import('traceglint-local-cli');try{await m.nativeBinaryPath();process.exitCode=1}catch(e){if(e.code!=='UNSUPPORTED_PLATFORM')process.exitCode=1;else console.log(e.code)}") -join [Environment]::NewLine
 if($LASTEXITCODE -or $unsupported.Trim() -ne 'UNSUPPORTED_PLATFORM'){throw 'Simulated unsupported platform was not refused'}
}finally{Pop-Location}
if($Live){
 $old=$env:TRACEGLINT_NPM_CONSUMER;$oldHash=$env:TRACEGLINT_NPM_NATIVE_SHA;$oldMode=$env:TRACEGLINT_NPM_ALPHA
 try{$env:TRACEGLINT_NPM_CONSUMER=$use;$env:TRACEGLINT_NPM_NATIVE_SHA=$digest;$env:TRACEGLINT_NPM_ALPHA=if($alpha){'1'}else{'0'};& node (Join-Path $root 'lab/m30-native-npm.ts');if($LASTEXITCODE){throw 'Installed native and SDK real CLI failed'}}
 finally{$env:TRACEGLINT_NPM_CONSUMER=$old;$env:TRACEGLINT_NPM_NATIVE_SHA=$oldHash;$env:TRACEGLINT_NPM_ALPHA=$oldMode}
}
$missing=(& node (Join-Path $minus 'node_modules/traceglint-local-cli/cli.mjs') capabilities 2>&1)|Out-String
if($LASTEXITCODE -ne 2 -or !$missing.Contains('NATIVE_PACKAGE_MISSING')){throw 'Missing binary was not refused'}
# Only change the disposable installed native copy; never change the published original/cache.
$copy=(Resolve-Path -LiteralPath (Join-Path $use 'node_modules/traceglint-native-win32-x64/traceglint.exe')).Path
if(!$copy.StartsWith($use+'\',[StringComparison]::OrdinalIgnoreCase) -or (Get-Item -LiteralPath $copy).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected test copy'}
$fs=[IO.File]::Open($copy,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
try{$b=$fs.ReadByte();$fs.Position=0;$fs.WriteByte($b -bxor 1);$fs.Flush()}finally{$fs.Dispose()}
$bad=(& $shim capabilities 2>&1)|Out-String
if($LASTEXITCODE -ne 2 -or !$bad.Contains('NATIVE_HASH_MISMATCH') -or (Get-FileHash -LiteralPath $bin).Hash -ne $digest){throw 'Tamper gate failed'}
$report=[ordered]@{utc=[datetimeoffset]::UtcNow.ToString('o');version=$v;release=$release;nativeManifestSchema=if($schemaV2){'traceglint.native-targets.v2'}else{'legacy'};nativeSourceCommit=$engineCommit;engineSourceSha256=$engineDigest;nativeSHA256=$digest;nativeBytes=$expectedBytes;nativeTarBytes=$packs[0].size;wrapperTarBytes=$packs[1].size;nativeIntegrity=$packs[0].integrity;wrapperIntegrity=$packs[1].integrity;sdkTarBytes=if($sdkMeta){$sdkMeta.size}else{$null};sdkIntegrity=if($sdkMeta){$sdkMeta.integrity}else{$null};noInstallHooks=$true;offlineInstalled=$true;installedBinCallsNative=$true;localNpmExec=$true;consumerPathWithSpaces=$true;liveBrowserAndSDK=[bool]$Live;simulatedUnsupportedPlatformRefused=$true;missingPackageRefused=$true;modifiedBinaryRefused=$true;published=$false}
# Keep the tiny report and the tested tarballs; drop only own known unpacked staging/consumer copies.
$removed=[int64]0
foreach($d in @($np,$js,$use,$minus)){$target=(Resolve-Path -LiteralPath $d).Path;if(!$target.StartsWith($dir+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Outside staging area'}
$nodes=@(Get-Item -LiteralPath $target -Force)+@(Get-ChildItem -LiteralPath $target -Recurse -Force)
if($nodes|Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}){throw 'Refuse linked staging tree'}
$removed+=[int64](($nodes|Where-Object {!$_.PSIsContainer}|Measure-Object Length -Sum).Sum);Remove-Item -LiteralPath $target -Recurse -Force;if(Test-Path -LiteralPath $target){throw 'Staging cleanup failed'}}
$report.removedLogicalBytes=$removed
[IO.File]::WriteAllText((Join-Path $root "output/m6-native-npm-$id.json"),($report|ConvertTo-Json -Depth 4),[Text.UTF8Encoding]::new($false))
$report|ConvertTo-Json -Depth 3
# The last tested native process intentionally returns 2 for a tampered
# installed copy. All expected negatives and cleanup have now been verified;
# report the wrapper's successful outcome to callers chaining this script.
exit 0
