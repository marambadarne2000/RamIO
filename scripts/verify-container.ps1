param([switch]$SkipBuild,[switch]$SkipChecks)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'local-env.ps1')
$docker=Get-RamioDockerExecutable
$project='ramio-container-verify'
$envFile=Join-Path $root '.tools/container-verification.env'
New-Item -ItemType Directory -Path (Join-Path $root '.tools') -Force | Out-Null
if(-not(Test-Path -LiteralPath $envFile)){'RAMIO_VERIFY_PASSWORD='+[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)) | Set-Content -LiteralPath $envFile}
$options=@('compose','--project-name',$project,'--env-file',$envFile,'--file',(Join-Path $root 'compose.verify.yaml'))
try {
  if(-not $SkipBuild){
    foreach($target in $(if($SkipChecks){@('backend','frontend')}else{@('backend','frontend','checks')})){
      & $docker build --target $target --tag "ramio-${target}:local" $root
      if($LASTEXITCODE -ne 0){throw "Build failed: $target"}
    }
  }
  & $docker @options up -d --wait --wait-timeout 180
  if($LASTEXITCODE -ne 0){throw 'Verification stack did not become healthy'}
  & (Join-Path $PSScriptRoot 'node.ps1') node (Join-Path $root 'frontend/scripts/verify-container-api.mjs')
  if($LASTEXITCODE -ne 0){throw 'Container API verification failed'}
  if(-not $SkipChecks){
    New-Item -ItemType Directory -Path (Join-Path $root '.tools/container-checks') -Force | Out-Null
    & $docker @options --profile checks run --rm checks
    if($LASTEXITCODE -ne 0){throw 'Linux backend/UI verification failed'}
  }
  # Only the isolated verification stack is recreated. Never delete or recreate the user's volume.
  & $docker @options up -d --force-recreate --wait --wait-timeout 180
  if($LASTEXITCODE -ne 0){throw 'Verification stack recreation failed'}
  & (Join-Path $PSScriptRoot 'node.ps1') node (Join-Path $root 'frontend/scripts/verify-container-api.mjs') --after-restart
  if($LASTEXITCODE -ne 0){throw 'Container persistence verification failed'}
} finally {
  & $docker @options logs --no-color --tail 100 *> (Join-Path $root '.tools/day13-container-services.log')
  & $docker @options --profile checks down
  # Kept for repeatable restart checks; no down -v against any project.
}
