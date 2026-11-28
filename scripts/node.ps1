param(
    [ValidateSet('node', 'npm', 'npx')]
    [string]$Tool = 'node',
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ToolArguments
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$nodeRuntime = if($env:OS -eq 'Windows_NT'){Get-ChildItem -LiteralPath (Join-Path $projectRoot '.tools/node24') -Directory -ErrorAction SilentlyContinue | Select-Object -First 1}else{$null}
$previousPath = $env:PATH
try {
    if($nodeRuntime){$env:PATH=$nodeRuntime.FullName+[IO.Path]::PathSeparator+$env:PATH}
    $nodeCommand=if($nodeRuntime){Join-Path $nodeRuntime.FullName 'node.exe'}else{(Get-Command node -ErrorAction Stop).Source}
    $major=& $nodeCommand -p 'process.versions.node.split(".")[0]'
    if($LASTEXITCODE -ne 0 -or $major -ne '24'){throw 'Node 24 is required. See README.md for setup.'}
    $executable=if($nodeRuntime){Join-Path $nodeRuntime.FullName $(if($Tool -eq 'node'){'node.exe'}else{"$Tool.cmd"})}else{(Get-Command $Tool -ErrorAction Stop).Source}
    & $executable @ToolArguments
    if ($LASTEXITCODE -ne 0) { throw "$Tool failed with exit code $LASTEXITCODE" }
} finally { $env:PATH = $previousPath }
