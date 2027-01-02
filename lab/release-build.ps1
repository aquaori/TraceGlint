# Local unsigned Windows x64 candidate; never prints machine-specific source paths.
# Reproducible identity is checked via checksums, not assumed from source version.
[CmdletBinding()]param([switch]$Offline)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
. (Join-Path $PSScriptRoot 'native-provenance.ps1')
if(!$IsWindows){throw 'This release build is qualified only with PowerShell 7 on Windows x64.'}
if($env:CARGO_ENCODED_RUSTFLAGS -or $env:RUSTFLAGS){throw 'Use a shell without custom RUSTFLAGS for this release build.'}
$homeRoot=[Environment]::GetFolderPath('UserProfile')
$cargoHome=if($env:CARGO_HOME){[IO.Path]::GetFullPath($env:CARGO_HOME)}else{Join-Path $homeRoot '.cargo'}
$flags=@("-Clink-arg=/Brepro","--remap-path-prefix=$homeRoot=/user","--remap-path-prefix=$cargoHome=/cargo","--remap-path-prefix=$root=/traceglint")
Push-Location -LiteralPath $root
try{
 $before=Get-TraceGlintEngineIdentity $root
 $env:CARGO_ENCODED_RUSTFLAGS=$flags -join [char]31
 $argv=@('build','--release','--locked','-j','2');if($Offline){$argv+='--offline'}
 & cargo @argv
 if($LASTEXITCODE){throw 'Release build failed.'}
 $file=Join-Path $root 'target/release/traceglint.exe'
 $bytes=[IO.File]::ReadAllBytes($file)
 if($bytes.Length -ge 10000000){throw 'Executable exceeds the release size budget.'}
 $texts=@([Text.Encoding]::ASCII.GetString($bytes),[Text.Encoding]::Unicode.GetString($bytes),[Text.Encoding]::Unicode.GetString($bytes,1,$bytes.Length-1))
 foreach($prefix in @($root,$homeRoot,$cargoHome)){
   foreach($form in @($prefix,$prefix.Replace('\','/'))){foreach($text in $texts){if($text.Contains($form,[StringComparison]::OrdinalIgnoreCase)){throw 'Build still contains a local source or user path; do not distribute it.'}}}
 }
 $after=Get-TraceGlintEngineIdentity $root
 if($after.engineSourceSha256 -cne $before.engineSourceSha256 -or $after.engineSourceSha256Ordinal -cne $before.engineSourceSha256Ordinal -or $after.nativeSourceCommit -cne $before.nativeSourceCommit){throw 'Native engine source changed during build'}
 $receipt=[ordered]@{schema='traceglint.native-build.v1';platform='win32-x64';nativeSHA256=(Get-FileHash -LiteralPath $file).Hash.ToLowerInvariant();nativeBytes=$bytes.Length;engineSourceSha256=$after.engineSourceSha256;engineSourceSha256Ordinal=$after.engineSourceSha256Ordinal;nativeSourceCommit=$after.nativeSourceCommit;sourceFiles=$after.sourceFiles;buildPolicy='locked MSVC remap/Brepro'}
 [IO.File]::WriteAllText((Join-Path $root 'target/release/traceglint-build.json'),($receipt|ConvertTo-Json -Depth 4),[Text.UTF8Encoding]::new($false))
 [pscustomobject]@{bytes=$receipt.nativeBytes;sha256=$receipt.nativeSHA256;nativeSourceCommit=$receipt.nativeSourceCommit;engineSourceSha256=$receipt.engineSourceSha256;engineSourceSha256Ordinal=$receipt.engineSourceSha256Ordinal;privateSourcePaths='not found in ASCII/UTF-16 LE views'}
}finally{Remove-Item Env:CARGO_ENCODED_RUSTFLAGS -ErrorAction SilentlyContinue;Pop-Location}
