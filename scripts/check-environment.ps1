param([switch]$RunContainerTest)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$checks = [System.Collections.Generic.List[object]]::new()

function Invoke-SetupCheck([string]$Name, [scriptblock]$Action) {
    try {
        $details = (& $Action 2>&1 | Out-String).Replace([string][char]0, '').Trim()
        $checks.Add([pscustomobject]@{ Tool = $Name; Status = 'PASS'; Details = $details })
    } catch {
        $checks.Add([pscustomobject]@{ Tool = $Name; Status = 'FAIL'; Details = $_.Exception.Message })
    }
}

Invoke-SetupCheck 'Git' { & git --version; if ($LASTEXITCODE -ne 0) { throw 'Git check failed.' } }
Invoke-SetupCheck 'Java 21' {
    $runtime = Get-ChildItem -LiteralPath (Join-Path ([System.IO.Path]::GetTempPath()) 'ramio-tools/java21') -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
    $javaExecutable = if ($runtime) { Join-Path $runtime.FullName 'bin/java.exe' } elseif ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin/java.exe' } else { 'java' }
    $version = (& $javaExecutable -version 2>&1 | Out-String)
    if ($version -notmatch 'version "21\.') { throw "Expected Java 21. Found: $version" }
    $version.Trim()
}
Invoke-SetupCheck 'Node 24' { & (Join-Path $PSScriptRoot 'node.ps1') node --version }
Invoke-SetupCheck 'npm' { & (Join-Path $PSScriptRoot 'node.ps1') npm --version }
Invoke-SetupCheck 'WSL' { & wsl --version; if ($LASTEXITCODE -ne 0) { throw 'WSL check failed.' } }

$dockerCandidates = @(
    (Join-Path $env:LOCALAPPDATA 'Programs/DockerDesktop/resources/bin/docker.exe'),
    'C:/Program Files/Docker/Docker/resources/bin/docker.exe'
)
$dockerExecutable = $dockerCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $dockerExecutable) {
    $dockerExecutable = (Get-Command docker -ErrorAction SilentlyContinue).Source
}
Invoke-SetupCheck 'Docker client + engine' {
    if (-not $dockerExecutable) { throw 'Docker CLI not installed.' }
    $desktopStatus = (& $dockerExecutable desktop status 2>&1 | Out-String)
    if ($LASTEXITCODE -ne 0 -or $desktopStatus -notmatch '(?m)^\s*Status\s+running\s*$') {
        throw 'Docker Desktop engine is not running. Complete any pending Windows restart and start Docker Desktop.'
    }
    & $dockerExecutable version
    if ($LASTEXITCODE -ne 0) { throw 'Docker engine is not responding successfully. Check restart requirements and Docker logs.' }
}
Invoke-SetupCheck 'Docker Compose' {
    if (-not $dockerExecutable) { throw 'Docker CLI not installed.' }
    & $dockerExecutable compose version
    if ($LASTEXITCODE -ne 0) { throw 'Docker Compose check failed.' }
}
if ($RunContainerTest) {
    Invoke-SetupCheck 'Container execution' {
        if (-not $dockerExecutable) { throw 'Docker CLI not installed.' }
        & $dockerExecutable run --rm hello-world
        if ($LASTEXITCODE -ne 0) { throw 'Container execution failed.' }
    }
}
$checks | Format-List
if ($checks.Status -contains 'FAIL') { exit 1 }
