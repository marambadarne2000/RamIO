param(
    [ValidateSet('run', 'test', 'package')]
    [string]$Task = 'run'
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeRoot = Join-Path ([System.IO.Path]::GetTempPath()) 'ramio-tools/java21'
$jdkArchive = Join-Path $projectRoot '.tools/jdk21.zip'
$temporaryJdk = Get-ChildItem -LiteralPath $runtimeRoot -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $temporaryJdk -and (Test-Path -LiteralPath $jdkArchive)) {
    New-Item -ItemType Directory -Path $runtimeRoot -Force | Out-Null
    Expand-Archive -LiteralPath $jdkArchive -DestinationPath $runtimeRoot -Force
    $temporaryJdk = Get-ChildItem -LiteralPath $runtimeRoot -Directory | Select-Object -First 1
}
$previousJavaHome = $env:JAVA_HOME
$previousPath = $env:PATH
$previousMavenHome = $env:MAVEN_USER_HOME
$previousDatabaseEnvironment = @{}
. (Join-Path $PSScriptRoot 'local-env.ps1')
$databaseEnvironment = Get-RamioLocalEnvironment -ProjectRoot $projectRoot
try {
    foreach ($name in $databaseEnvironment.Keys) {
        $previousDatabaseEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        if (-not $previousDatabaseEnvironment[$name]) {
            [Environment]::SetEnvironmentVariable($name, $databaseEnvironment[$name], 'Process')
        }
    }
    if ($Task -eq 'run') {
        if (-not $env:RAMIO_DATABASE_URL) { & (Join-Path $PSScriptRoot 'database.ps1') start }
    } else {
        & (Join-Path $PSScriptRoot 'database.ps1') test
    }
    $env:MAVEN_USER_HOME = Join-Path ([System.IO.Path]::GetTempPath()) 'ramio-tools/maven'
    if ($temporaryJdk) {
        $env:JAVA_HOME = $temporaryJdk.FullName
        $env:PATH = (Join-Path $temporaryJdk.FullName 'bin') + ';' + $env:PATH
    }
    Push-Location (Join-Path $projectRoot 'backend')
    try {
        $mavenTask = switch ($Task) {
            'run' { 'package' }
            'test' { 'test' }
            'package' { 'package' }
        }
        $mavenOptions = @('--batch-mode', '--no-transfer-progress', "-Dmaven.repo.local=$env:MAVEN_USER_HOME/repository")
        if ($Task -eq 'run') { $mavenOptions += '-DskipTests' }
        & .\mvnw.cmd @mavenOptions $mavenTask
        if ($LASTEXITCODE -ne 0) { throw "Maven failed with exit code $LASTEXITCODE" }
        if ($Task -eq 'run') {
            # Use a relative jar path: Windows Java launchers can misread Hebrew arguments.
            & java -jar target/ramio-0.0.1-SNAPSHOT.jar
            if ($LASTEXITCODE -ne 0) { throw "Server failed with exit code $LASTEXITCODE" }
        }
    } finally { Pop-Location }
} finally {
    $env:JAVA_HOME = $previousJavaHome
    $env:PATH = $previousPath
    $env:MAVEN_USER_HOME = $previousMavenHome
    foreach ($name in $previousDatabaseEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($name, $previousDatabaseEnvironment[$name], 'Process')
    }
}
