# Prepare local archives only. No git writes, uploads, installer, or PATH changes.
# PowerShell 7, Rust registry cache matching Cargo.lock. Never stage the whole checkout.
[CmdletBinding()]param([switch]$DevelopmentCandidate)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
. (Join-Path $PSScriptRoot 'native-provenance.ps1')
if(!$IsWindows){throw 'Only Windows x64 was qualified.'}
Push-Location -LiteralPath $root
try{
 $tag=[DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ')
 $base=Join-Path $root "output/release/$tag"
 if(Test-Path -LiteralPath $base){throw 'Release staging directory already exists.'}
 $source=Join-Path $base 'source';$binary=Join-Path $base 'portable'
 foreach($d in @($source,$binary)){[void][IO.Directory]::CreateDirectory($d)}
 $utf=[Text.UTF8Encoding]::new($false)
 $docs=@('docs/portable-windows.md','docs/m2-guide.md','docs/m3-guide.md','docs/m4-guide.md','docs/m5-capabilities.md','docs/release-validation.md','docs/qualification.json','docs/native-mcp.md','docs/qualification-alpha-2.json')
 $common=@('LICENSE','examples/errors.glint','examples/triage.glint','examples/mini-timeline.json')+$docs
 # Explicit, reviewed source paths only; update this list when adding a public
 # module, guide, adapter or reproducible lab. Never copy the entire work tree.
 $rust=@('accessibility','artifacts','boundary','capture','casefile','cdp','console_values','control','correlation','coverage','debug_values','debugger','error_context','evidence_source','generations','glint','glint_script','heap','heap_group','inspect','launch','large_heap','large_input','large_trace','layout','lib','main','mcp','demo','policy_issues','preflight','probe','program','projected_capture','projected_rows','projection','record_guard','records','response_match','runtime','source_stack','sourcemap','storage','streams','trace','trace_cpu_stream','trace_input','watches','worker_http')|%{"src/$_.rs"}
 $lab=@('alpha2-first-use-holdout','aevia-repair-driver','aevia-repair-variant','m37-aevia-blind-host','m38-agent-entry','m39-launch','m39-guardian','m40-performance-cases','m40-performance-pilot','m40-performance-qualify','m40-performance-reference','m41-capture-focus','m42-memory-cases','m42-memory-qualify','m42-memory-matched','m42-memory-pilot','m43-sdk-launch','m44-native-targets','m44-installed-sdk','m45-heap-growth','m46-visibility','m47-capability-topics','m48-policy','m49-policy-issues','m50-storage-json','m51-json-boundary','m52-coverage-fixture','m52-js-coverage','m53-worker-owner-qualify','m53-worker-http','m55-source-stack','m55-stack-qualification','m56-combined-investigation','m57-report-oracle','m59-joint-holdout','m61-trace-holdout','m62-disconnected-idle','m63-native-timeline','m64-save-example','m65-filter-holdout','m66-trace-matched','m67-workbench-close','m68-report-holdout','m70-error-context','m72-dispatch-holdout','m73-error-discovery-holdout','bench','browser','client','e2e','hit-test','m1-pairs','m1-retention','m1-stability','m2-control','m2-dom','m2-layout','m2-records','m2-storage','m2-streams','m2-suite','m2-targets','m3-correlate','m3-fixture','m3-mapping','m3-oracle','m3-probe','m3-recovery','m3-suite','m4-capture-resource','m4-heap-fixture','m4-heap','m4-suite','m4-trace-fixture','m4-trace','m5-accessibility','m5-browser-compat','m5-compiler','m5-control','m5-errors','m5-import','m5-lifecycle','m5-native','m5-panel-memory','m5-record-cancel','m5-scale','m5-suite','m5-todomvc','m6-actual-values','m6-batch','m6-case','m6-console-values','m6-debug-values','m6-glint','m6-mcp','m6-response','m6-scope','m6-sdk','m6-suite','m7-existing-page','m7-import-edges','m7-scale','m7-todomvc','m8-agent-task','m8-program-watch','m8-suite','m9-ipc','m9-save-comparison','m10-projected-rows','m11-mcp-live','m12-boundary','m13-storage-boundary','m14-debug-ownership','m14-stream-values','m15-joint-capture','m16-cdp-sink','m16-interference','m16-recipe','m17-glint-cli','m18-adhoc','m19-holdout-host','m19-holdout-score','m20-selective','m21-investigation','m22-mcp-investigation','m23-aevia-real','m23-query-metadata','m24-source-completeness','m24-worker-cdp','m25-timeline-workbench','m26-investigation-plan','m27-repair-holdout','m29-ws-channels','m30-native-npm','m31-real-perf','m31-hotspots','m32-owned-heap','m32-heap-string-limit','m33-native-mcp','m34-focus','m35-first-use','m36-agent-pilot','todomvc-resources','probe','release-size','resident','portable-smoke')|%{"lab/$_.ts"}
 $scripts=@('archive-cold-fixtures','bundle-release','ci-native','m4-memory','m6-mcp','m6-native-npm','m6-npm','m23-aevia-prepare','measure-import','native-provenance','prune-generated','release-build')|%{"lab/$_.ps1"}
 $previewDocs=@('actual-token-evaluation','agent-holdout','agent-entry','agent-joint-pilot','agent-trace-multiround','save-investigation','agent-filter-pilot','agent-trace-paired','agent-report-paired','portable-linux','agent-memory-pilot','agent-performance-pilot','agent-repair-holdout','agent-tool-pilot','agent-recipes','build-and-test','current-product-scope','development-candidate','development-qualification','release-alpha-3','release-alpha-4','release-beta-1','glint-quickstart','interference','language/glint-spec','language/examples','large-imports','launch','post-alpha-preview','real-aevia','real-performance','real-memory','source-completeness','structured-observations','task-comparison')|%{"docs/$_.md"}
 $sdk=@('sdk/LICENSE','sdk/README.md','sdk/evidence.d.mts','sdk/evidence.mjs','sdk/package.json','adapters/mcp/LICENSE','adapters/mcp/README.md','adapters/mcp/package.json','adapters/mcp/server.mjs','adapters/playwright/README.md','adapters/playwright/trace.mjs','adapters/playwright/trace.d.mts','packaging/npm/README.md','packaging/npm/cli.mjs','packaging/npm/resolve.d.mts','packaging/npm/resolve.mjs','packaging/npm/native-target.json')
 $skill=@('skills/traceglint/SKILL.md','skills/traceglint/references/network.md','skills/traceglint/references/performance.md','skills/traceglint/references/memory.md','skills/traceglint/references/debugging.md')
 $public=@('.github/workflows/native.yml','.github/workflows/live-browser.yml','lab/ci-live.py','lab/bundle-unix.py','Cargo.toml','Cargo.lock','package.json','package-lock.json','tsconfig.json','README.md','.gitignore','lab/m6-sdk-consumer.mts','lab/todomvc-license.md','examples/failure-program.glint','examples/failure-watch.glint','examples/granted-values.glint','examples/investigation.glint','examples/save-investigation.mjs')+$common+$rust+@("src/mcp/mcp_evidence.rs","src/mcp/mcp_protocol.rs","src/mcp/mcp_reports.rs","src/mcp/mcp_timeline.rs")+$lab+$scripts+$previewDocs+$sdk+$skill
 function Copy-One([string]$from,[string]$to){
   $item=Get-Item -LiteralPath $from
   if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Refusing staged link.'}
   [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($to))
   [IO.File]::Copy($item.FullName,$to,$false)
 }
 foreach($rel in $public){Copy-One (Join-Path $root $rel) (Join-Path $source $rel)}
 $portableDocs=if($DevelopmentCandidate){@('LICENSE','examples/errors.glint','examples/triage.glint','examples/mini-timeline.json')}else{$common}
 foreach($rel in $portableDocs){Copy-One (Join-Path $root $rel) (Join-Path $binary $rel)}
 $portableEntry=if($DevelopmentCandidate){'docs/development-candidate.md'}else{'docs/portable-windows.md'}
 Copy-One (Join-Path $root $portableEntry) (Join-Path $binary 'README.md')
 Copy-One (Join-Path $root 'target/release/traceglint.exe') (Join-Path $binary 'traceglint.exe')
 if((Get-Item -LiteralPath (Join-Path $binary 'traceglint.exe')).Length -ge 10000000){throw 'Binary exceeds budget.'}
 # Complete supplied license notices for the locked Windows Cargo graph,
 # including build/proc-macro packages (a conservative superset of linked code).
 $raw=& cargo metadata --locked --offline --format-version 1 --filter-platform x86_64-pc-windows-msvc
 if($LASTEXITCODE){throw 'Locked graph unavailable.'};$meta=$raw|ConvertFrom-Json
 $version=(@($meta.packages|Where-Object name -eq 'traceglint'))[0].version
 $runtimeVersion=(& (Join-Path $binary 'traceglint.exe') --version | ConvertFrom-Json).version
 if($LASTEXITCODE -or !$version -or $runtimeVersion -cne $version){throw 'Executable and source package versions do not match.'}
 $releaseTag=if($DevelopmentCandidate){$null}else{'v'+$version}
 # Portable is intentionally small; preserve links to included documents and
 # pin any omitted public-source references to the matching release tag.
 foreach($doc in Get-ChildItem -LiteralPath $binary -Recurse -File -Filter '*.md'){
  $rel=[IO.Path]::GetRelativePath($binary,$doc.FullName)
  $sourceRel=if($rel -eq 'README.md'){$portableEntry}else{$rel}
  $from=Join-Path $source $sourceRel
  $value=[IO.File]::ReadAllText($doc.FullName)
  $value=[regex]::Replace($value,'(\[[^\]]*\]\()([^)\s]+)(\))',[Text.RegularExpressions.MatchEvaluator]{
   param($m)
   $link=$m.Groups[2].Value
   if($link.StartsWith('#') -or $link.Contains('://') -or $link.StartsWith('mailto:')){return $m.Value}
   $parts=$link.Split('#',2)
   $target=[IO.Path]::GetFullPath((Join-Path (Split-Path $from) $parts[0]))
   if(!$target.StartsWith($source+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase) -or !(Test-Path -LiteralPath $target -PathType Leaf)){throw "Invalid source reference in $rel"}
   $targetRel=[IO.Path]::GetRelativePath($source,$target)
   $inPortable=Join-Path $binary $targetRel
   $dest=if(Test-Path -LiteralPath $inPortable -PathType Leaf){[IO.Path]::GetRelativePath($doc.DirectoryName,$inPortable).Replace('\','/')}elseif($DevelopmentCandidate){throw 'Development portable README refers to an omitted local document; keep it self-contained.'}else{'https://github.com/aquaori/TraceGlint/blob/'+$releaseTag+'/'+$targetRel.Replace('\','/')}
   if($parts.Count -eq 2){$dest+='#'+$parts[1]}
   $m.Groups[1].Value+$dest+$m.Groups[3].Value
  })
  [IO.File]::WriteAllText($doc.FullName,$value,$utf)
 }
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
 $nativeBuild=$null
 $buildPath=Join-Path $root 'target/release/traceglint-build.json'
 if(Test-Path -LiteralPath $buildPath -PathType Leaf){
  $r=Get-Content -LiteralPath $buildPath -Raw -Encoding UTF8|ConvertFrom-Json
  $actual=Get-TraceGlintEngineIdentity $source
  $live=Get-TraceGlintEngineIdentity $root
  if($r.schema -ne 'traceglint.native-build.v1' -or $r.platform -ne 'win32-x64' -or $r.nativeSHA256 -cne (Get-FileHash -LiteralPath $exe.FullName).Hash.ToLowerInvariant() -or $r.nativeBytes -ne $exe.Length -or $r.engineSourceSha256 -cne $actual.engineSourceSha256 -or $r.engineSourceSha256 -cne $live.engineSourceSha256 -or $r.nativeSourceCommit -cne $live.nativeSourceCommit){throw 'Native build receipt does not match staged source and executable'}
  if($r.engineSourceSha256Ordinal -and ($r.engineSourceSha256Ordinal -cne $actual.engineSourceSha256Ordinal -or $r.engineSourceSha256Ordinal -cne $live.engineSourceSha256Ordinal)){throw 'Ordinal engine source digest mismatch'}
  $nativeBuild=$r
 }
 $development=$null
 if($DevelopmentCandidate){
  if(!$nativeBuild -or $nativeBuild.nativeSourceCommit -cnotmatch '^[a-f0-9]{40}$'){throw 'Development candidate requires clean committed native source and a matching remapped build receipt'}
  $development=[ordered]@{kind='local-unpublished-development';commit=$nativeBuild.nativeSourceCommit;baseVersion=$version}
 }
 $manifest=[ordered]@{schema='traceglint.local-release.v1';version=$version;releaseTag=$releaseTag;developmentCandidate=$development;platform='Windows x64 MSVC';unsigned=$true;archives=@($srcZip,$binZip);exe=[ordered]@{sha256=(Get-FileHash -LiteralPath $exe.FullName).Hash.ToLowerInvariant();bytes=$exe.Length};nativeBuild=$nativeBuild;noticePackages=$count;sourcePolicy='explicit reviewed allowlist; optional local-app harness source only, no app code/artifacts, private harness, raw captures, private design/handoff, local output or .git directory'}
 [IO.File]::WriteAllText((Join-Path $base 'SHA256SUMS.json'),($manifest|ConvertTo-Json -Depth 6),$utf)
 $base;$manifest|ConvertTo-Json -Depth 6
} finally {Pop-Location}
