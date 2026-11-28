# Read-only API verification against existing development data; no public HTTP probes.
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

function Get-AnalyticsApi([string]$Path, [int]$ExpectedStatus = 200) {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:18080$Path" -SkipHttpErrorCheck -TimeoutSec 15
    $text = if ($response.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($response.Content) } else { [string]$response.Content }
    if ([int]$response.StatusCode -ne $ExpectedStatus) { throw "GET $Path returned $([int]$response.StatusCode): $text" }
    return ConvertFrom-Json -InputObject $text -NoEnumerate
}

function Get-BusinessSnapshot {
    $sql = @'
SELECT
 (SELECT count(*)::text || ':' || coalesce(md5(string_agg(row_to_json(w)::text, '|' ORDER BY id)), '') FROM websites w)
 || ';' ||
 (SELECT count(*)::text || ':' || coalesce(md5(string_agg(row_to_json(c)::text, '|' ORDER BY id)), '') FROM check_results c)
 || ';' ||
 (SELECT count(*)::text || ':' || coalesce(md5(string_agg(md5(row_to_json(a)::text), '|' ORDER BY id)), '') FROM website_audits a)
'@
    $snapshot = & $docker @composeOptions exec -T postgres psql -X -U $localEnvironment['RAMIO_DATABASE_USER'] -d ramio -At -v ON_ERROR_STOP=1 -c $sql
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the data verification snapshot.' }
    return ($snapshot | Out-String).Trim()
}

function Assert-Aggregates([object]$Summary, [object[]]$Series) {
    if ($Summary.totalChecks -ne ($Summary.successfulChecks + $Summary.redirectChecks + $Summary.failedChecks)) {
        throw 'Status totals do not add up.'
    }
    if ($Summary.networkFailures -gt $Summary.failedChecks -or $Summary.responseTimeSamples -gt $Summary.totalChecks) {
        throw 'Sample counts are inconsistent.'
    }
    $bucketTotal = ($Series | Measure-Object -Property totalChecks -Sum).Sum
    if ($bucketTotal -ne $Summary.totalChecks) { throw 'Graph buckets do not match the full time-range total.' }
    if (($Summary.totalChecks -eq 0) -ne ($null -eq $Summary.successRatePercent)) { throw 'Empty success rate is incorrect.' }
    if (($Summary.responseTimeSamples -eq 0) -ne ($null -eq $Summary.avgResponseTimeMs)) { throw 'Empty response-time average is incorrect.' }
}

try {
    foreach ($name in $localEnvironment.Keys) {
        $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        [Environment]::SetEnvironmentVariable($name, $localEnvironment[$name], 'Process')
    }
    & (Join-Path $PSScriptRoot 'database.ps1') start
    $before = Get-BusinessSnapshot
    $server = Start-Process -FilePath $javaExecutable -ArgumentList @('-jar', 'target/ramio-0.0.1-SNAPSHOT.jar',
        '--server.port=18080', '--ramio.scheduler.enabled=false', '--spring.datasource.url=jdbc:postgresql://127.0.0.1:15432/ramio') `
        -WorkingDirectory (Join-Path $projectRoot 'backend') -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $projectRoot '.tools/day06-server.log') `
        -RedirectStandardError (Join-Path $projectRoot '.tools/day06-server-error.log')
    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        if ($server.HasExited) { throw 'Analytics verification server exited; inspect the startup logs.' }
        try {
            $null = Invoke-RestMethod 'http://127.0.0.1:18080/api/health' -TimeoutSec 1
            $ready = $true
            break
        } catch { Start-Sleep -Milliseconds 500 }
    }
    if (-not $ready) { throw 'Analytics verification server did not become ready.' }
    $default = Get-AnalyticsApi '/api/dashboard'
    if ($default.window.bucketSeconds -ne 3600 -or @($default.responseTimeSeries).Count -ne 24) { throw 'Default hourly graph is incorrect.' }
    Assert-Aggregates $default.checks $default.responseTimeSeries

    $to = [DateTimeOffset]::UtcNow
    $from = $to.AddDays(-7)
    $range = '?from=' + [Uri]::EscapeDataString($from.ToString('o')) + '&to=' + [Uri]::EscapeDataString($to.ToString('o'))
    $dashboard = Get-AnalyticsApi ("/api/dashboard$range")
    Assert-Aggregates $dashboard.checks $dashboard.responseTimeSeries
    $sites = Get-AnalyticsApi '/api/websites'
    if (@($sites).Count -ne $dashboard.websites.total) { throw 'Dashboard and website list counts differ.' }
    $counts = $dashboard.websites
    if ($counts.total -ne ($counts.active + $counts.paused) -or
        $counts.total -ne ($counts.latestUp + $counts.latestRedirect + $counts.latestDown + $counts.notChecked)) {
        throw 'Website inventory counts do not add up.'
    }
    $verified = 0
    foreach ($site in $sites) {
        $details = Get-AnalyticsApi "/api/websites/$($site.id)"
        if ($details.status -ne $site.status) { throw 'List and detail latest statuses differ.' }
        $history = Get-AnalyticsApi ("/api/websites/$($site.id)/checks$range&limit=1")
        Assert-Aggregates $history.summary $history.responseTimeSeries
        if ($history.total -ne $history.summary.totalChecks -or @($history.items).Count -gt 1) { throw 'History pagination is incorrect.' }
        if ($history.hasMore -ne ($history.total -gt @($history.items).Count)) { throw 'History hasMore is incorrect.' }
        if ($site.lastCheck) {
            $checkedAt = [DateTimeOffset]::Parse($site.lastCheck.checkedAt)
            if ($checkedAt -ge $from -and $checkedAt -lt $to -and $history.items[0].id -ne $site.lastCheck.id) {
                throw 'Latest website check does not match its history.'
            }
        }
        $invalid = Get-AnalyticsApi "/api/websites/$($site.id)/checks?limit=0" 400
        if ($invalid.code -ne 'INVALID_ANALYTICS_REQUEST') { throw 'Invalid history query has no useful error code.' }
        $verified++
    }
    $null = Get-AnalyticsApi '/api/websites/9223372036854775807/checks' 404
    $invalidDashboard = Get-AnalyticsApi '/api/dashboard?from=not-a-date' 400
    if ($invalidDashboard.code -ne 'INVALID_ANALYTICS_REQUEST') { throw 'Invalid dashboard query has no useful error code.' }
    $after = Get-BusinessSnapshot
    if ($before -ne $after) { throw 'Stored data changed during read-only analytics verification.' }
    $report = [ordered]@{
        dashboard = $true; history = $true; latestChecks = $true; rangeFilters = $true
        boundedPagination = $true; graphTotals = $true; invalidQueriesRejected = $true
        storedDataUnchanged = $true; websitesVerified = $verified
        checksInLast24Hours = $default.checks.totalChecks; checksInSelected7Days = $dashboard.checks.totalChecks
    }
    $report | ConvertTo-Json | Set-Content (Join-Path $projectRoot '.tools/day06-analytics-verification.json') -Encoding utf8
    $report | ConvertTo-Json
} finally {
    if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id }
    foreach ($name in $previousEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], 'Process')
    }
}
