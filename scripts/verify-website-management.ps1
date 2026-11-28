# Exercises the packaged CRUD API using only a newly created temporary website.
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
New-Item -ItemType Directory -Path (Join-Path $projectRoot '.tools') -Force | Out-Null
. (Join-Path $PSScriptRoot 'local-env.ps1')
$localEnvironment = Get-RamioLocalEnvironment -ProjectRoot $projectRoot
$docker = Get-RamioDockerExecutable
$composeOptions = @('compose', '--project-name', 'ramio', '--env-file', (Join-Path $projectRoot '.env'),
    '--file', (Join-Path $projectRoot 'compose.yaml'))
$jdk = Get-ChildItem -LiteralPath (Join-Path ([System.IO.Path]::GetTempPath()) 'ramio-tools/java21') -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
$javaExecutable = if ($jdk) { Join-Path $jdk.FullName 'bin/java.exe' } elseif ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin/java.exe' } else { 'java' }
$previousEnvironment = @{}
$server = $null
$websiteId = $null

function Invoke-ManagementApi([string]$Method, [string]$Path, [object]$Body, [int]$ExpectedStatus) {
    $request = @{ Method = $Method; Uri = "http://127.0.0.1:18080$Path"; SkipHttpErrorCheck = $true; TimeoutSec = 20 }
    if ($null -ne $Body) {
        $request.ContentType = 'application/json; charset=utf-8'
        $request.Body = $Body | ConvertTo-Json -Depth 5 -Compress
    }
    $response = Invoke-WebRequest @request
    $responseText = if ($response.Content -is [byte[]]) {
        [Text.Encoding]::UTF8.GetString($response.Content)
    } else { [string]$response.Content }
    if ([int]$response.StatusCode -ne $ExpectedStatus) {
        throw "$Method $Path returned $([int]$response.StatusCode), expected $ExpectedStatus. $responseText"
    }
    # PowerShell may expose application/problem+json as bytes instead of text.
    return [pscustomobject]@{ StatusCode = [int]$response.StatusCode; Headers = $response.Headers; Content = $responseText }
}

function Get-StableWebsiteInventory {
    $items = (Invoke-ManagementApi 'GET' '/api/websites' $null 200).Content | ConvertFrom-Json -NoEnumerate
    foreach ($item in $items) { $item.PSObject.Properties.Remove('stale') }
    return ConvertTo-Json -InputObject $items -Depth 8 -Compress
}

function Get-VerificationHistoryCount([long]$Id) {
    $sql = "SELECT count(*) FROM check_results WHERE website_id = $Id"
    $count = & $docker @composeOptions exec -T postgres psql -X -U $localEnvironment['RAMIO_DATABASE_USER'] -d ramio -At -v ON_ERROR_STOP=1 -c $sql
    if ($LASTEXITCODE -ne 0) { throw 'Verification database query failed.' }
    return [long](($count | Out-String).Trim())
}

try {
    foreach ($name in $localEnvironment.Keys) {
        $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        [Environment]::SetEnvironmentVariable($name, $localEnvironment[$name], 'Process')
    }
    & (Join-Path $PSScriptRoot 'database.ps1') start
    $server = Start-Process -FilePath $javaExecutable -ArgumentList @('-jar', 'target/ramio-0.0.1-SNAPSHOT.jar',
        '--server.port=18080', '--ramio.scheduler.enabled=false', '--spring.datasource.url=jdbc:postgresql://127.0.0.1:15432/ramio') `
        -WorkingDirectory (Join-Path $projectRoot 'backend') -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $projectRoot '.tools/day05-server.log') `
        -RedirectStandardError (Join-Path $projectRoot '.tools/day05-server-error.log')
    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        if ($server.HasExited) { throw 'Verification server exited. See .tools/day05-server-error.log.' }
        try {
            $null = Invoke-RestMethod 'http://127.0.0.1:18080/api/health' -TimeoutSec 1
            $ready = $true
            break
        } catch { Start-Sleep -Milliseconds 500 }
    }
    if (-not $ready) { throw 'Verification server did not become ready.' }
    $baseline = Get-StableWebsiteInventory
    $uniqueToken = [Guid]::NewGuid().ToString('N')
    $url = "https://example.com/?ramio-smoke=$uniqueToken"
    $createdResponse = Invoke-ManagementApi 'POST' '/api/websites' @{ name = 'RamIO smoke test'; url = $url } 201
    $websiteId = [long](($createdResponse.Content | ConvertFrom-Json).id)
    if ([string]$createdResponse.Headers.Location -ne "/api/websites/$websiteId") { throw 'Create Location header is incorrect.' }
    $null = Invoke-ManagementApi 'PATCH' "/api/websites/$websiteId" @{ name = 'Renamed smoke test'; paused = $true } 200
    $measurement = (Invoke-ManagementApi 'POST' "/api/websites/$websiteId/checks" $null 200).Content | ConvertFrom-Json
    $measurement | ConvertTo-Json | Set-Content (Join-Path $projectRoot '.tools/day05-live-measurement.json') -Encoding utf8
    if ($measurement.url -ne $url) { throw 'Manual check returned a different target.' }
    if ($null -eq $measurement.httpStatus) {
        if ($measurement.status -ne 'DOWN' -or $null -ne $measurement.responseTimeMs -or
            $measurement.errorType -notin @('DNS', 'TLS', 'CONNECTION', 'TIMEOUT', 'INTERRUPTED')) {
            throw 'Network failure was not represented as a valid monitoring result.'
        }
    } else {
        $expectedSiteStatus = if ($measurement.httpStatus -ge 200 -and $measurement.httpStatus -lt 300) { 'UP' }
            elseif ($measurement.httpStatus -ge 300 -and $measurement.httpStatus -lt 400) { 'REDIRECT' } else { 'DOWN' }
        if ($measurement.status -ne $expectedSiteStatus -or $null -eq $measurement.responseTimeMs -or $null -ne $measurement.errorType) {
            throw 'HTTP measurement has inconsistent status fields.'
        }
    }
    if ((Get-VerificationHistoryCount $websiteId) -ne 1) { throw 'Manual check was not saved.' }
    $newUrl = "$url&target=2"
    $resetRequired = (Invoke-ManagementApi 'PATCH' "/api/websites/$websiteId" @{ url = $newUrl } 409).Content | ConvertFrom-Json
    if ($resetRequired.code -ne 'HISTORY_RESET_REQUIRED') { throw ('Unexpected reset response: ' + ($resetRequired | ConvertTo-Json -Compress)) }
    if ((Get-VerificationHistoryCount $websiteId) -ne 1) { throw 'Rejected URL edit modified history.' }
    $null = Invoke-ManagementApi 'PATCH' "/api/websites/$websiteId" @{ url = $newUrl; confirmHistoryReset = $true } 200
    if ((Get-VerificationHistoryCount $websiteId) -ne 0) { throw 'Confirmed URL edit did not clear history.' }
    $null = Invoke-ManagementApi 'PATCH' "/api/websites/$websiteId" @{ paused = $false } 200
    $details = (Invoke-ManagementApi 'GET' "/api/websites/$websiteId" $null 200).Content | ConvertFrom-Json
    if ($details.paused -or $details.name -ne 'Renamed smoke test' -or $details.url -ne $newUrl) { throw 'Updated website details are incorrect.' }
    $deletedId = $websiteId
    $null = Invoke-ManagementApi 'DELETE' "/api/websites/$websiteId" $null 204
    $websiteId = $null
    $null = Invoke-ManagementApi 'GET' "/api/websites/$deletedId" $null 404
    $after = Get-StableWebsiteInventory
    if ($baseline -ne $after) { throw 'Existing website records changed during smoke verification.' }
    $report = [ordered]@{
        create = $true; readAndList = $true; rename = $true; pauseAndResume = $true
        realManualCheckWhilePaused = $true; confirmationRequired = $true
        historyReset = $true; delete = $true; existingWebsitesPreserved = $true
        httpStatus = $measurement.httpStatus; responseTimeMs = $measurement.responseTimeMs
        observedWebsiteStatus = $measurement.status; observedErrorType = $measurement.errorType
        checkedAt = $measurement.checkedAt
    }
    $report | ConvertTo-Json | Set-Content (Join-Path $projectRoot '.tools/day05-management-verification.json') -Encoding utf8
    $report | ConvertTo-Json
} finally {
    if ($websiteId -and $server -and -not $server.HasExited) {
        try { $null = Invoke-ManagementApi 'DELETE' "/api/websites/$websiteId" $null 204 }
        catch { Write-Warning 'The temporary smoke-test website could not be removed; inspect the verification log.' }
    }
    if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id }
    foreach ($name in $previousEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], 'Process')
    }
}
