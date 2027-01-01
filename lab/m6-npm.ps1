# Rehearse a local npm package. No registry publication/install hooks or global install.
[CmdletBinding()]param()
$ErrorActionPreference='Stop';$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location -LiteralPath $root
try{
 $suffix=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();$dir=Join-Path $root "output/m6 SDK consumer $suffix";$pack=Join-Path $dir 'pack';$consumer=Join-Path $dir 'consumer'
 foreach($d in @($pack,$consumer)){[void][IO.Directory]::CreateDirectory($d)}
 $meta=(& npm.cmd pack ./sdk --offline --ignore-scripts --json --pack-destination "$pack") -join [Environment]::NewLine
 if($LASTEXITCODE){throw 'npm pack failed'};$meta=($meta|ConvertFrom-Json)[0]
 $expected=@('LICENSE','README.md','evidence.d.mts','evidence.mjs','package.json')
 if(@(Compare-Object ($expected|Sort-Object) ($meta.files.path|Sort-Object)).Count){throw 'Unexpected tarball members'}
 $tgz=Join-Path $pack $meta.filename
 $integrity='sha512:'+([Convert]::ToHexString([Security.Cryptography.SHA512]::HashData([IO.File]::ReadAllBytes($tgz)))).ToLowerInvariant()
 $npmHex='sha512:'+([Convert]::ToHexString([Convert]::FromBase64String($meta.integrity.Substring(7)))).ToLowerInvariant()
 if($integrity -ne $npmHex){throw 'Tarball integrity mismatch'}
 [IO.File]::WriteAllText((Join-Path $consumer package.json),'{"name":"synthetic-consumer","private":true,"type":"module"}')
 & npm.cmd install --prefix "$consumer" --offline --ignore-scripts --no-audit --no-fund --no-save --package-lock=false "$tgz"
 if($LASTEXITCODE){throw 'Clean offline package install failed'}
 Copy-Item -LiteralPath (Join-Path $root 'lab/m6-sdk-consumer.mts') -Destination (Join-Path $consumer 'consumer.mts')
 & node ./node_modules/typescript/bin/tsc --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --noEmit --skipLibCheck (Join-Path $consumer 'consumer.mts')
 if($LASTEXITCODE){throw 'Public declarations do not typecheck'}
 Push-Location -LiteralPath $consumer
 try{& node --input-type=module -e "import {openEvidenceReader,parseSealedSummary} from 'traceglint-evidence-sdk'; if(typeof openEvidenceReader!=='function'||typeof parseSealedSummary!=='function')process.exit(1)";if($LASTEXITCODE){throw 'Package exports unavailable'}}finally{Pop-Location}
 $oldSDK=$env:TRACEGLINT_SDK_MODULE
 try{$env:TRACEGLINT_SDK_MODULE=Join-Path $consumer 'node_modules/traceglint-evidence-sdk/evidence.mjs'; & node lab/m6-sdk.ts; if($LASTEXITCODE){throw 'Installed SDK failed real CLI integration'}; if($env:TRACEGLINT_TEST_INVESTIGATION -eq '1'){& node lab/m21-investigation.ts;if($LASTEXITCODE){throw 'Installed investigation failed real CLI integration'}};if($env:TRACEGLINT_TEST_TIMELINE -eq '1'){& node lab/m25-timeline-workbench.ts;if($LASTEXITCODE){throw 'Installed timeline failed real CLI integration'}};if($env:TRACEGLINT_TEST_PLAN -eq '1'){& node lab/m26-investigation-plan.ts;if($LASTEXITCODE){throw 'Installed Glint plan failed real CLI integration'}}}finally{$env:TRACEGLINT_SDK_MODULE=$oldSDK}
 $dest=Join-Path $root "output/m6-npm-$suffix.json"
 $report=[ordered]@{utc=[DateTimeOffset]::UtcNow.ToString('o');package=$meta.name;version=$meta.version;bytes=$meta.size;unpackedBytes=$meta.unpackedSize;integrity=$meta.integrity;files=$expected;publicTypecheck=$true;offlineInstall=$true;runtimeExports=$true;realBrowser=$true;investigation=($env:TRACEGLINT_TEST_INVESTIGATION -eq '1');timeline=($env:TRACEGLINT_TEST_TIMELINE -eq '1');plannedInvestigation=($env:TRACEGLINT_TEST_PLAN -eq '1');published=$false;installScripts=$false}
 [IO.File]::WriteAllText($dest,($report|ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false));$dest;$report|ConvertTo-Json -Depth 3
}finally{Pop-Location}
