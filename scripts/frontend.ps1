param([ValidateSet('dev', 'build', 'preview', 'typecheck', 'verify', 'verify:management')][string]$Task = 'dev')

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location (Join-Path $projectRoot 'frontend')
try {
    if (-not (Test-Path -LiteralPath 'node_modules')) {
        & (Join-Path $PSScriptRoot 'node.ps1') npm ci --cache (Join-Path $projectRoot '.tools/npm-cache')
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    & (Join-Path $PSScriptRoot 'node.ps1') npm run $Task
} finally { Pop-Location }
