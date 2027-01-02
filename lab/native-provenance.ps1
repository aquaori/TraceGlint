# Shared native engine source identity; no private paths in returned metadata.
function Get-TraceGlintEngineIdentity([string]$Root){
 $base=(Resolve-Path -LiteralPath $Root).Path
 $src=Join-Path $base 'src'
 if((Get-Item -LiteralPath $src -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked source tree'}
 $nodes=@(Get-ChildItem -LiteralPath $src -Recurse -Force)
 if($nodes|Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}){throw 'Linked source member'}
 $files=@('Cargo.toml','Cargo.lock')+@($nodes|Where-Object {!$_.PSIsContainer}|ForEach-Object {[IO.Path]::GetRelativePath($base,$_.FullName).Replace('\','/')})
 $files=@($files|Sort-Object -CaseSensitive)
 $rows=@()
 foreach($rel in $files){
  $p=(Resolve-Path -LiteralPath (Join-Path $base $rel)).Path
  if(!$p.StartsWith($base+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase) -or (Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Source outside reviewed tree'}
  $rows+=("$rel "+(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant())
 }
 $raw=[Text.Encoding]::UTF8.GetBytes(($rows -join "`n")+"`n")
 $digest=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($raw)).ToLowerInvariant()
 # The original Windows receipt used culture-aware Sort-Object. Preserve it
 # for older local bundles; the ordinal companion is stable across OSes.
 $ordinal=[string[]]$rows.Clone()
 [Array]::Sort($ordinal,[StringComparer]::Ordinal)
 $canonical=[Text.Encoding]::UTF8.GetBytes(($ordinal -join "`n")+"`n")
 $ordinalDigest=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($canonical)).ToLowerInvariant()
 $commit=$null
 if((Test-Path -LiteralPath (Join-Path $base '.git')) -and (Get-Command git -ErrorAction SilentlyContinue)){
  $id=(& git -C $base rev-parse --verify HEAD 2>$null) -join ''
  if($LASTEXITCODE -eq 0 -and $id -cmatch '^[a-f0-9]{40}$'){
   $changes=@(& git -C $base status --porcelain --untracked-files=all -- Cargo.toml Cargo.lock src 2>$null)
   if($LASTEXITCODE -eq 0 -and $changes.Count -eq 0){
    $tracked=@(& git -C $base ls-files -- Cargo.toml Cargo.lock src 2>$null)
    if($LASTEXITCODE -eq 0 -and @(Compare-Object ($tracked|Sort-Object -CaseSensitive) $files -CaseSensitive).Count -eq 0){$commit=$id}
   }
  }
 }
 [ordered]@{engineSourceSha256=$digest;engineSourceSha256Ordinal=$ordinalDigest;nativeSourceCommit=$commit;sourceFiles=$files.Count}
}
