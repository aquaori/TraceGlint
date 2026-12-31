# Pack local source; install exact official SDK as an optional independently verified development oracle.
[CmdletBinding()]param([switch]$Offline,[switch]$Live)
$ErrorActionPreference='Stop';$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location -LiteralPath $root
try{
 $prefix=Join-Path $root 'output/m6-official-mcp-oracle';[void][IO.Directory]::CreateDirectory($prefix)
 $tgzs=@();foreach($p in @('sdk','adapters/mcp')){
 $m=(& npm.cmd pack "./$p" --offline --ignore-scripts --json --pack-destination "$prefix") -join [Environment]::NewLine
 if($LASTEXITCODE){throw 'local pack failed'};$m=($m|ConvertFrom-Json)[0];$tgzs+=Join-Path $prefix $m.filename}
 $opt=@('--registry=https://registry.npmjs.org');if($Offline){$opt+=@('--offline')}
 & npm.cmd install --prefix "$prefix" --save-exact --ignore-scripts --no-fund --no-audit @opt '@modelcontextprotocol/client@2.6.0' @tgzs
 if($LASTEXITCODE){throw 'official oracle / local package install failed'}
 & node lab/m6-mcp.ts;if($LASTEXITCODE){throw 'MCP independent fixture failed'}
 if($Live){ & node lab/m11-mcp-live.ts;if($LASTEXITCODE){throw 'MCP sealed session fixture failed'}}
}finally{Pop-Location}
