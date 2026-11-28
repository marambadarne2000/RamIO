function Get-RamioLocalEnvironment {
    param([string]$ProjectRoot)
    $envFile = Join-Path $ProjectRoot '.env'
    if (-not (Test-Path -LiteralPath $envFile)) {
        $developmentPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
        $testPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
        @(
            'RAMIO_DATABASE_USER=ramio'
            'RAMIO_SCHEDULER_ENABLED=true'
            "RAMIO_DATABASE_PASSWORD=$developmentPassword"
            'RAMIO_TEST_DATABASE_USER=ramio_test'
            "RAMIO_TEST_DATABASE_PASSWORD=$testPassword"
        ) | Set-Content -LiteralPath $envFile -Encoding utf8
    }
    $values = @{}
    foreach ($line in Get-Content -LiteralPath $envFile) {
        if ($line -match '^\s*(RAMIO_(?:TEST_)?DATABASE_(?:USER|PASSWORD)|RAMIO_SCHEDULER_ENABLED)=(.*)$') {
            $values[$Matches[1]] = $Matches[2].Trim()
        }
    }
    foreach ($name in @('RAMIO_DATABASE_USER', 'RAMIO_DATABASE_PASSWORD', 'RAMIO_TEST_DATABASE_USER', 'RAMIO_TEST_DATABASE_PASSWORD')) {
        if (-not $values.ContainsKey($name) -or [string]::IsNullOrWhiteSpace($values[$name])) {
            throw "Missing $name in local .env file. Existing credentials were not overwritten."
        }
    }
    if ($values.ContainsKey('RAMIO_SCHEDULER_ENABLED') -and $values['RAMIO_SCHEDULER_ENABLED'] -notmatch '^(?i:true|false)$') {
        throw 'RAMIO_SCHEDULER_ENABLED must be true or false in local .env.'
    }
    return $values
}

function Get-RamioDockerExecutable {
    $onPath=Get-Command docker -ErrorAction SilentlyContinue
    if($onPath){return $onPath.Source}
    $candidates = @(
        $(if($env:LOCALAPPDATA){Join-Path $env:LOCALAPPDATA 'Programs/DockerDesktop/resources/bin/docker.exe'}),
        'C:/Program Files/Docker/Docker/resources/bin/docker.exe'
    )
    $executable = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $executable) { $executable = (Get-Command docker -ErrorAction SilentlyContinue).Source }
    if (-not $executable) { throw 'Docker is not installed. See docs/DOCKER-SETUP.md.' }
    return $executable
}
