param([ValidateSet('start','status','stop','logs')][string]$Task='start')
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'local-env.ps1')
$null=Get-RamioLocalEnvironment -ProjectRoot $root
$docker=Get-RamioDockerExecutable
$options=@('compose','--project-name','ramio','--env-file',(Join-Path $root '.env'),'--file',(Join-Path $root 'compose.yaml'),'--profile','app')
$localAi=Test-Path -LiteralPath (Join-Path $root '.tools/local-ai.enabled')
if($localAi){$options+=@('--env-file',(Join-Path $root '.tools/local-ai.env'),'--file',(Join-Path $root 'compose.ai.yaml'),'--profile','local-ai')}
[string[]]$arguments=@(switch($Task){
  'start' {@('up','-d','--build','--wait','--wait-timeout','180','frontend')}
  'status' {@('ps')}
  'stop' {if($localAi){@('stop','frontend','backend','ollama')}else{@('stop','frontend','backend')}}
  'logs' {@('logs','--tail','80','frontend','backend')}
})
& $docker @options @arguments
if($LASTEXITCODE -ne 0){throw "Container operation failed: $Task"}
if($Task -eq 'start'){'RamI/O: http://127.0.0.1:5180 (or RAMIO_APP_PORT from .env). Existing PostgreSQL volume retained.'}
