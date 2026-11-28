$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'local-env.ps1')
$fixtureRoot = Join-Path (Split-Path -Parent $PSScriptRoot) ('.tools/env-fixture-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $fixtureRoot | Out-Null
$fixtureFile = Join-Path $fixtureRoot '.env'
try {
    $credentials = @('RAMIO_DATABASE_USER=fixture', 'RAMIO_DATABASE_PASSWORD=fixture-only', 'RAMIO_TEST_DATABASE_USER=test-fixture', 'RAMIO_TEST_DATABASE_PASSWORD=test-fixture-only')
    foreach ($option in @('true', 'false', 'TRUE')) {
        ($credentials + "RAMIO_SCHEDULER_ENABLED=$option") | Set-Content -LiteralPath $fixtureFile
        $before = [IO.File]::ReadAllText($fixtureFile)
        $values = Get-RamioLocalEnvironment -ProjectRoot $fixtureRoot
        if ($values['RAMIO_SCHEDULER_ENABLED'] -cne $option) { throw 'Scheduler option was not loaded' }
        if ([IO.File]::ReadAllText($fixtureFile) -cne $before) { throw 'Existing settings were modified' }
    }
    $credentials | Set-Content -LiteralPath $fixtureFile
    $values = Get-RamioLocalEnvironment -ProjectRoot $fixtureRoot
    if ($values.ContainsKey('RAMIO_SCHEDULER_ENABLED')) { throw 'Legacy file compatibility failed' }
    ($credentials + 'RAMIO_SCHEDULER_ENABLED=invalid') | Set-Content -LiteralPath $fixtureFile
    $rejected = $false
    try { Get-RamioLocalEnvironment -ProjectRoot $fixtureRoot | Out-Null } catch { $rejected = $true }
    if (-not $rejected) { throw 'Invalid scheduler option was accepted' }
    'PASS: scheduler settings true/false, legacy compatibility, invalid input rejection, existing settings preserved.'
} finally {
    if (Test-Path -LiteralPath $fixtureFile) { Remove-Item -LiteralPath $fixtureFile }
    Remove-Item -LiteralPath $fixtureRoot
}
