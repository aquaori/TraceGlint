# Stage a Windows x64 npm native/wrapper pair, never publish/reserve a name or invoke install hooks.
[CmdletBinding()]param([Parameter(Mandatory=$true)][string]$PortableRoot)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path;$src=(Resolve-Path -LiteralPath $PortableRoot).Path
$digest='7410619def5003b09d08c861d96713cf792b8754192e6c9ae56a98258e9b0206';$bin=Join-Path $src traceglint.exe
if((Get-FileHash -LiteralPath $bin).Hash -ne $digest){throw 'Expected the qualified published alpha executable'}
if((Get-Item -LiteralPath $bin).Length -ne 2272768 -or !(Test-Path -LiteralPath (Join-Path $src 'THIRD-PARTY-NOTICES.txt'))){throw 'Incomplete portable input'}
$id=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();$dir=Join-Path $root "output/m6-native-pack-$id";if(Test-Path -LiteralPath $dir){throw 'Do not overwrite'}
$np=Join-Path $dir native;$js=Join-Path $dir wrapper;$use=Join-Path $dir consumer;$minus=Join-Path $dir no-native
foreach($p in @($np,$js,$use,$minus)){[void][IO.Directory]::CreateDirectory($p)}
function Manifest($d,$m){[IO.File]::WriteAllText((Join-Path $d package.json),($m|ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false))}
$v='0.1.0-dev.0'
Manifest $np ([ordered]@{name='traceglint-native-win32-x64';version=$v;private=$true;description='Unpublished Windows x64 alpha native package';os=@('win32');cpu=@('x64');license='MIT';exports=@{'./binary'='./traceglint.exe'};files=@('traceglint.exe','THIRD-PARTY-NOTICES.txt','LICENSE')})
Manifest $js ([ordered]@{name='traceglint-local-cli';version=$v;private=$true;type='module';description='Unpublished Rust CLI launcher';engines=@{node='>=22'};license='MIT';bin=@{traceglint='cli.mjs'};exports=@{'.'=@{types='./resolve.d.mts';import='./resolve.mjs'}};files=@('cli.mjs','resolve.mjs','resolve.d.mts','LICENSE','README.md');optionalDependencies=@{'traceglint-native-win32-x64'=$v}})
foreach($f in @('traceglint.exe','THIRD-PARTY-NOTICES.txt','LICENSE')){Copy-Item -LiteralPath (Join-Path $src $f) -Destination (Join-Path $np $f)}
Copy-Item -LiteralPath (Join-Path $root LICENSE) -Destination (Join-Path $js LICENSE)
foreach($f in @('cli.mjs','resolve.mjs','resolve.d.mts','README.md')){Copy-Item -LiteralPath (Join-Path $root ('packaging/npm/'+$f)) -Destination (Join-Path $js $f)}
$packs=@();foreach($d in @($np,$js)){$raw=(& npm.cmd pack "$d" --offline --ignore-scripts --json --pack-destination "$dir") -join [Environment]::NewLine;if($LASTEXITCODE){throw 'Pack failed'};$packs+=($raw|ConvertFrom-Json)[0]}
$native=Join-Path $dir $packs[0].filename;$wrapper=Join-Path $dir $packs[1].filename
if(@(Compare-Object (@('LICENSE','THIRD-PARTY-NOTICES.txt','package.json','traceglint.exe')|Sort-Object) ($packs[0].files.path|Sort-Object)).Count){throw 'Unexpected native members'}
if(@(Compare-Object (@('LICENSE','README.md','cli.mjs','resolve.mjs','resolve.d.mts','package.json')|Sort-Object) ($packs[1].files.path|Sort-Object)).Count){throw 'Unexpected wrapper members'}
foreach($p in $packs){$tar=Join-Path $dir $p.filename;$actual='sha512-'+[Convert]::ToBase64String([Security.Cryptography.SHA512]::HashData([IO.File]::ReadAllBytes($tar)));if($actual -ne $p.integrity){throw 'Tarball integrity mismatch'}}
foreach($d in @($use,$minus)){Manifest $d @{name='traceglint-local-smoke';version='0.0.0';private=$true;type='module'}}
& npm.cmd install --prefix "$use" --offline --ignore-scripts --no-audit --no-fund --package-lock=false --no-save "$native" "$wrapper";if($LASTEXITCODE){throw 'Offline pair failed'}
& npm.cmd install --prefix "$minus" --offline --ignore-scripts --no-audit --no-fund --omit=optional --package-lock=false --no-save "$wrapper";if($LASTEXITCODE){throw 'Omitted-platform setup failed'}
$shim=Join-Path $use 'node_modules/.bin/traceglint.cmd'
$caps=(& $shim capabilities) -join [Environment]::NewLine
if($LASTEXITCODE -or ($caps|ConvertFrom-Json).status -ne 'ok' -or ($caps|ConvertFrom-Json).operators -contains 'group'){throw 'Expected published alpha capabilities via installed npm bin'}
$missing=(& node (Join-Path $minus 'node_modules/traceglint-local-cli/cli.mjs') capabilities 2>&1)|Out-String
if($LASTEXITCODE -ne 2 -or !$missing.Contains('NATIVE_PACKAGE_MISSING')){throw 'Missing binary was not refused'}
# Only change the disposable installed native copy; never change the published original/cache.
$copy=(Resolve-Path -LiteralPath (Join-Path $use 'node_modules/traceglint-native-win32-x64/traceglint.exe')).Path
if(!$copy.StartsWith($use+'\',[StringComparison]::OrdinalIgnoreCase) -or (Get-Item -LiteralPath $copy).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected test copy'}
$fs=[IO.File]::Open($copy,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
try{$b=$fs.ReadByte();$fs.Position=0;$fs.WriteByte($b -bxor 1);$fs.Flush()}finally{$fs.Dispose()}
$bad=(& $shim capabilities 2>&1)|Out-String
if($LASTEXITCODE -ne 2 -or !$bad.Contains('NATIVE_HASH_MISMATCH') -or (Get-FileHash -LiteralPath $bin).Hash -ne $digest){throw 'Tamper gate failed'}
$report=[ordered]@{utc=[datetimeoffset]::UtcNow.ToString('o');version=$v;release='v0.1.0-alpha';nativeSHA256=$digest;nativeBytes=2272768;nativeTarBytes=$packs[0].size;wrapperTarBytes=$packs[1].size;nativeIntegrity=$packs[0].integrity;wrapperIntegrity=$packs[1].integrity;noInstallHooks=$true;offlineInstalled=$true;installedBinCallsNative=$true;missingPackageRefused=$true;modifiedBinaryRefused=$true;published=$false}
[IO.File]::WriteAllText((Join-Path $root "output/m6-native-npm-$id.json"),($report|ConvertTo-Json -Depth 4))
# Keep the tiny report and the tested tarballs; drop only own known unpacked staging/consumer copies.
foreach($d in @($np,$js,$use,$minus)){$target=(Resolve-Path -LiteralPath $d).Path;if(!$target.StartsWith($dir+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Outside staging area'}
$nodes=@(Get-Item -LiteralPath $target -Force)+@(Get-ChildItem -LiteralPath $target -Recurse -Force)
if($nodes|Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}){throw 'Refuse linked staging tree'};Remove-Item -LiteralPath $target -Recurse -Force}
$report|ConvertTo-Json -Depth 3
