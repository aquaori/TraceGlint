# Prepare local archives only. No git writes, uploads, installer, or PATH changes.
# PowerShell 7, Rust registry cache matching Cargo.lock. Never stage the whole checkout.
[CmdletBinding()]param()
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if(!$IsWindows){throw 'Only Windows x64 was qualified.'}
Push-Location -LiteralPath $root
try{
 $tag=[DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ')
 $base=Join-Path $root "output/release/$tag"
 if(Test-Path -LiteralPath $base){throw 'Release staging directory already exists.'}
 $source=Join-Path $base 'source';$binary=Join-Path $base 'portable'
 foreach($d in @($source,$binary)){[void][IO.Directory]::CreateDirectory($d)}
 $utf=[Text.UTF8Encoding]::new($false)
 $docs=@('docs/portable-windows.md','docs/m2-guide.md','docs/m3-guide.md','docs/m4-guide.md','docs/m5-capabilities.md','docs/release-validation.md','docs/qualification.json')
 $common=@('LICENSE','examples/errors.glint','examples/triage.glint','examples/mini-timeline.json')+$docs
 $rust=@('accessibility','artifacts','capture','cdp','control','correlation','debugger','generations','glint','heap','inspect','layout','lib','main','preflight','probe','record_guard','records','runtime','sourcemap','storage','streams','trace')|%{"src/$_.rs"}
 $lab=@('bench','browser','client','e2e','hit-test','m1-pairs','m1-retention','m1-stability','m2-control','m2-dom','m2-layout','m2-records','m2-storage','m2-streams','m2-suite','m2-targets','m3-correlate','m3-fixture','m3-mapping','m3-oracle','m3-probe','m3-recovery','m3-suite','m4-capture-resource','m4-heap-fixture','m4-heap','m4-suite','m4-trace-fixture','m4-trace','m5-accessibility','m5-browser-compat','m5-compiler','m5-control','m5-errors','m5-import','m5-lifecycle','m5-native','m5-panel-memory','m5-record-cancel','m5-scale','m5-suite','m5-todomvc','probe','release-size','resident','portable-smoke')|%{"lab/$_.ts"}
 $public=@('Cargo.toml','Cargo.lock','package.json','package-lock.json','tsconfig.json','README.md','.gitignore','docs/language/glint-spec.md','docs/language/examples.md','lab/release-build.ps1','lab/bundle-release.ps1','lab/measure-import.ps1','lab/m4-memory.ps1')+$common+$rust+$lab
 function Copy-One([string]$from,[string]$to){
   $item=Get-Item -LiteralPath $from
   if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Refusing staged link.'}
   [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($to))
   [IO.File]::Copy($item.FullName,$to,$false)
 }
 foreach($rel in $public){Copy-One (Join-Path $root $rel) (Join-Path $source $rel)}
 foreach($rel in $common){Copy-One (Join-Path $root $rel) (Join-Path $binary $rel)}
 Copy-One (Join-Path $root 'docs/portable-windows.md') (Join-Path $binary 'README.md')
 Copy-One (Join-Path $root 'target/release/traceglint.exe') (Join-Path $binary 'traceglint.exe')
 if((Get-Item -LiteralPath (Join-Path $binary 'traceglint.exe')).Length -ge 10000000){throw 'Binary exceeds budget.'}
 # Complete supplied license notices for the locked Windows Cargo graph,
 # including build/proc-macro packages (a conservative superset of linked code).
 $raw=& cargo metadata --locked --offline --format-version 1 --filter-platform x86_64-pc-windows-msvc
 if($LASTEXITCODE){throw 'Locked graph unavailable.'};$meta=$raw|ConvertFrom-Json
 $out=[Text.StringBuilder]::new()
 [void]$out.AppendLine('Third-party notices: locked Windows x64 Cargo graph, including build-only inputs. TraceGlint is MIT; dependencies retain their own terms. Chrome, test-only Preact, Node/Playwright, TypeScript and Chrome Trace Engine are external installations, not bundled here.')
 $count=0
 foreach($pkg in ($meta.packages|Where-Object name -ne 'traceglint'|Sort-Object name,version)){
   if(!$pkg.license){throw "Missing SPDX for $($pkg.name)"}
   $dir=Split-Path $pkg.manifest_path
   $files=@(Get-ChildItem -LiteralPath $dir -File|Where-Object Name -Match '^(COPYING|LICENSE|LICENCE|NOTICE)([.-]|$)')
   foreach($sub in @(Get-ChildItem -LiteralPath $dir -Directory|Where-Object Name -Match '^(licenses?|notices)$')){$files+=@(Get-ChildItem -LiteralPath $sub.FullName -Recurse -File)}
   if(!$files.Count){throw "No copyright/license text for $($pkg.name)"}
   [void]$out.AppendLine("");[void]$out.AppendLine("===== $($pkg.name) $($pkg.version) | $($pkg.license) =====")
   foreach($f in ($files|Sort-Object FullName)){
      if($f.Length -gt 2MB){throw 'Unexpected notice size.'}
      [void]$out.AppendLine([IO.Path]::GetRelativePath($dir,$f.FullName));[void]$out.AppendLine([IO.File]::ReadAllText($f.FullName))
   };$count++
 }
 foreach($d in @($source,$binary)){[IO.File]::WriteAllText((Join-Path $d 'THIRD-PARTY-NOTICES.txt'),$out.ToString(),$utf)}
 # No source maps, binaries except the requested EXE, raw dumps, hidden secrets,
 # private test traces, development caches or user-specific machine paths.
 $pattern=@('-----BEGIN [A-Z ]*PRIVATE KEY-----','gh[pousr]_[A-Za-z0-9]{34,}','github_pat_[A-Za-z0-9_]{65,}','AKIA[A-Z0-9]{16}')
 foreach($d in @($source,$binary)){
   foreach($f in Get-ChildItem -LiteralPath $d -Recurse -Force -File){
     if($f.Length -gt 12MB){throw "Unexpected large member $($f.Name)"}
     $bytes=[IO.File]::ReadAllBytes($f.FullName)
     $text=[Text.Encoding]::UTF8.GetString($bytes)
     foreach($path in @($root,[Environment]::GetFolderPath('UserProfile'))){foreach($form in @($path,$path.Replace('\','/'))){if($text.Contains($form,[StringComparison]::OrdinalIgnoreCase)){throw "Local path found in $($f.Name)"}}}
     if($f.Extension -ne '.exe' -and $f.Name -ne 'bundle-release.ps1'){foreach($match in $pattern){if($text -match $match){throw "Credential-shaped material in $($f.Name); investigate without printing."}}}
   }
 }
 function Zip-Checked([string]$d,[string]$name){
   $zip=Join-Path $base $name
   [IO.Compression.ZipFile]::CreateFromDirectory($d,$zip,[IO.Compression.CompressionLevel]::Optimal,$false)
   $z=[IO.Compression.ZipFile]::OpenRead($zip)
   try{
     $files=@(Get-ChildItem -LiteralPath $d -Recurse -Force -File);$names=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
     foreach($entry in $z.Entries){
        $rel=$entry.FullName.Replace('\','/');if(!$names.Add($rel) -or $rel.StartsWith('/') -or $rel.Contains('..') -or $rel.Contains(':')){throw 'Invalid ZIP member.'}
        $p=Join-Path $d $rel;$s=$entry.Open();try{$digest=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($s))}finally{$s.Dispose()}
        if($digest -ne (Get-FileHash -LiteralPath $p).Hash){throw 'ZIP byte verification failed.'}
     };if($names.Count -ne $files.Count){throw 'ZIP omitted or added members.'}
   }finally{$z.Dispose()}
   [ordered]@{file=$name;sha256=(Get-FileHash -LiteralPath $zip).Hash.ToLowerInvariant();bytes=(Get-Item -LiteralPath $zip).Length;verifiedMembers=$names.Count}
 }
 $srcZip=Zip-Checked $source 'traceglint-source.zip';$binZip=Zip-Checked $binary 'traceglint-windows-x64.zip';$exe=Get-Item -LiteralPath (Join-Path $binary 'traceglint.exe')
 $manifest=[ordered]@{schema='traceglint.local-release.v1';version='0.1.0';platform='Windows x64 MSVC';unsigned=$true;archives=@($srcZip,$binZip);exe=[ordered]@{sha256=(Get-FileHash -LiteralPath $exe.FullName).Hash.ToLowerInvariant();bytes=$exe.Length};noticePackages=$count;sourcePolicy='explicit allowlist; no private app harness, raw recordings, original design/handoff, local output or .git directory'}
 [IO.File]::WriteAllText((Join-Path $base 'SHA256SUMS.json'),($manifest|ConvertTo-Json -Depth 6),$utf)
 $base;$manifest|ConvertTo-Json -Depth 6
} finally {Pop-Location}
