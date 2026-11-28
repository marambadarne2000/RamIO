param([ValidateSet('start', 'test', 'status', 'stop', 'restart')][string]$Task = 'start')

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'local-env.ps1')
$null = Get-RamioLocalEnvironment -ProjectRoot $projectRoot
$docker = Get-RamioDockerExecutable
$composeOptions = @('compose', '--project-name', 'ramio', '--env-file', (Join-Path $projectRoot '.env'),
    '--file', (Join-Path $projectRoot 'compose.yaml'), '--profile', 'test')
[string[]]$databaseArguments = @(switch ($Task) {
    'start' { @('up', '-d', '--wait', '--wait-timeout', '60', 'postgres') }
    # This service has only tmpfs test data. Recreate it for an isolated clean test run.
    'test' { @('up', '-d', '--force-recreate', '--wait', '--wait-timeout', '60', 'postgres-test') }
    'status' { @('ps') }
    'stop' { @('stop') }
    'restart' { @('restart', '--timeout', '10', 'postgres') }
})
& $docker @composeOptions @databaseArguments
if ($LASTEXITCODE -ne 0) { throw "Database operation '$Task' failed with exit code $LASTEXITCODE" }
if ($Task -eq 'restart') {
    & $docker @composeOptions up -d --wait --wait-timeout 60 postgres
    if ($LASTEXITCODE -ne 0) { throw 'Database did not become healthy after restart.' }
}
