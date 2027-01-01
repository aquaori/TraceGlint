# Optional real Aevia oracle preparation. Exact committed sources only.
# Never runs a build in the Aevia checkout; no dotenv, data, user signing key,
# original deployment services, npm install, or Go dependency download.
[CmdletBinding()]param([Parameter(Mandatory=$true)][string]$AeviaRoot)
$ErrorActionPreference='Stop'
$project=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$repo=(Resolve-Path -LiteralPath $AeviaRoot).Path
$head=(& git -C $repo rev-parse HEAD).Trim()
if($LASTEXITCODE -or $head -cnotmatch '^[a-f0-9]{40}$'){throw 'Expected exact local Aevia Git HEAD'}
$out=Join-Path $project 'output'
[void][IO.Directory]::CreateDirectory($out);$out=(Resolve-Path -LiteralPath $out).Path
$scratch=Join-Path $out ('m23-aevia-backend-'+[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
if(Test-Path -LiteralPath $scratch){throw 'Fixture directory already exists'}
[void][IO.Directory]::CreateDirectory($scratch);$scratch=(Resolve-Path -LiteralPath $scratch).Path
if([IO.Path]::GetDirectoryName($scratch) -ne $out){throw 'Unexpected scratch parent'}
$utf8=[Text.UTF8Encoding]::new($false)
$envs=@('GOPROXY','GOSUMDB','GOTOOLCHAIN','GOMAXPROCS','CGO_ENABLED','GOWORK','GOFLAGS','APG_DIR','APG_TRUST_STORE','APG_TRUST_POLICY')
$saved=@{};foreach($n in $envs){$saved[$n]=[Environment]::GetEnvironmentVariable($n,'Process')}
$key=Join-Path $scratch 'ephemeral-apg-test.key'
function Export-Paths([string]$dest,[string[]]$paths){
 $entries=@(& git -C $repo ls-tree -r $head -- @paths)
 if($LASTEXITCODE -or !$entries.Count -or @($entries|Where-Object {$_ -notmatch '^(100644|100755) '}).Count){throw 'Nonordinary or missing committed source entries'}
 & git -C $repo archive --format=tar -o $dest $head -- @paths
 if($LASTEXITCODE){throw 'Git archive failed'}
 & tar.exe -xf $dest -C $scratch
 if($LASTEXITCODE){throw 'Extract failed'}
}
function Invoke-Apg([string[]]$Arguments){$text=(& $cli @Arguments) -join "\n";if($LASTEXITCODE){throw 'Actual APG CLI failed'};return $text.Trim()}
try{
 $archive=Join-Path $scratch 'backend-source.tar';Export-Paths $archive @('apps/backend')
 $pluginArchive=Join-Path $scratch 'native-apg-source.tar';Export-Paths $pluginArchive @('plugins/official/native-brushes','plugins/official/native-palette')
 $module=Join-Path $scratch 'apps/backend';$backend=Join-Path $scratch 'aevia-backend.exe';$cli=Join-Path $scratch 'apg.exe'
 $env:GOPROXY='off';$env:GOSUMDB='off';$env:GOTOOLCHAIN='local';$env:GOMAXPROCS='2';$env:CGO_ENABLED='0';$env:GOWORK='off';$env:GOFLAGS=''
 $w=[Diagnostics.Stopwatch]::StartNew()
 Push-Location -LiteralPath $module
 try{
  & go list -mod=readonly -deps ./cmd/aevia-backend | Out-Null;if($LASTEXITCODE){throw 'Required Go modules unavailable offline'}
  & go build -mod=readonly -p 2 -trimpath -o $backend ./cmd/aevia-backend;if($LASTEXITCODE){throw 'Isolated backend build failed'}
  & go build -mod=readonly -p 2 -trimpath -o $cli ./cmd/apg;if($LASTEXITCODE){throw 'Isolated APG CLI build failed'}
 }finally{Pop-Location}
 $w.Stop()
 $catalog=Join-Path $scratch 'apg-catalog-template';[void][IO.Directory]::CreateDirectory($catalog)
 $env:APG_DIR=$catalog;$env:APG_TRUST_STORE=Join-Path $catalog 'trust.json';$env:APG_TRUST_POLICY='require-signed'
 $pub=Invoke-Apg @('keygen',$key)
 if(!$pub){throw 'Test signing generated no public key'}
 [IO.File]::WriteAllText($env:APG_TRUST_STORE,(@{version=1;keys=@{'fixture-native'=$pub}}|ConvertTo-Json -Depth 4),$utf8)
 foreach($name in @('native-brushes','native-palette')){
  $manifest=Join-Path $scratch ('plugins/official/'+$name+'/manifest.json')
  $unsigned=Join-Path $scratch ($name+'.unsigned.apg');$signed=Join-Path $scratch ($name+'.signed.apg')
  [void](Invoke-Apg @('pack',$manifest,$unsigned));[void](Invoke-Apg @('sign',$unsigned,$signed,'fixture-native',$key))
  [void](Invoke-Apg @('install',$signed));[void](Invoke-Apg @('enable',('aevia.'+$name)))
 }
 $list=Invoke-Apg @('list');if($list -notmatch 'aevia\.native-brushes' -or $list -notmatch 'aevia\.native-palette'){throw 'Missing signed system packages'}
 $packages=[ordered]@{};foreach($name in @('aevia.native-brushes.apg','aevia.native-palette.apg','trust.json')){$p=Join-Path $catalog $name;$packages[$name]=(Get-FileHash -LiteralPath $p).Hash.ToLowerInvariant()}
 $receipt=[ordered]@{schema='traceglint.aevia-fixture.v1';head=$head;sourceArchiveSHA256=(Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant();backendSHA256=(Get-FileHash -LiteralPath $backend).Hash.ToLowerInvariant();backendBytes=(Get-Item -LiteralPath $backend).Length;goVersion=((& go version) -join ' ');offlineBuild=$true;buildSeconds=$w.Elapsed.TotalSeconds;packages=$packages;testTrustOnly=$true}
 [IO.File]::WriteAllText((Join-Path $scratch 'fixture-provenance.json'),($receipt|ConvertTo-Json -Depth 6),$utf8)
 Write-Host ('Fixture root: '+$scratch);$receipt|ConvertTo-Json -Depth 6
}finally{
 if(Test-Path -LiteralPath $key -PathType Leaf){$resolved=(Resolve-Path -LiteralPath $key).Path;if($resolved -ne $key -or [IO.Path]::GetDirectoryName($resolved) -ne $scratch){throw 'Unsafe temporary signing key path'};Remove-Item -LiteralPath $resolved -Force}
 foreach($n in $envs){[Environment]::SetEnvironmentVariable($n,$saved[$n],'Process')}
}
