# Run elevated only. Installs the WSL prerequisite, never restarts Windows.
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$logFile = Join-Path $projectRoot '.tools/wsl-admin.log'
$resultFile = Join-Path $projectRoot '.tools/wsl-admin-result.json'
$result = [ordered]@{ completed = $false; restartNeeded = $false; error = $null }
try {
    Start-Transcript -Path $logFile -Force | Out-Null
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Administrator privileges are required.'
    }
    & winget install --id Microsoft.WSL --exact --source winget --silent --accept-package-agreements --accept-source-agreements --disable-interactivity
    $installExit = $LASTEXITCODE
    if ($installExit -notin @(0, 3010, -1978335189)) {
        throw "WSL package installation failed: $installExit"
    }
    if ($installExit -eq 3010) { $result.restartNeeded = $true }
    $feature = Enable-WindowsOptionalFeature -Online -FeatureName VirtualMachinePlatform -All -NoRestart
    if ($feature.RestartNeeded) { $result.restartNeeded = $true }
    & wsl --version
    if ($LASTEXITCODE -ne 0) { throw 'WSL version verification failed.' }
    $result.completed = $true
} catch {
    $result.error = $_.Exception.Message
    Write-Output $result.error
} finally {
    $result | ConvertTo-Json | Set-Content -LiteralPath $resultFile -Encoding utf8
    try { Stop-Transcript | Out-Null } catch {}
}
if (-not $result.completed) { exit 1 }
