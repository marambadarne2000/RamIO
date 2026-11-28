param([ValidateSet('setup','status','unload')][string]$Task='status')
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'local-env.ps1')
$docker=Get-RamioDockerExecutable
$settings=Join-Path $root '.tools/local-ai.env'
if($Task -eq 'setup' -and -not(Test-Path -LiteralPath $settings)){
 & $docker pull ollama/ollama:latest
 if($LASTEXITCODE -ne 0){throw 'Ollama image download failed'}
 $digest=& $docker image inspect ollama/ollama:latest --format '{{index .RepoDigests 0}}'
 if($LASTEXITCODE -ne 0 -or $digest -notmatch '^ollama/ollama@sha256:[a-f0-9]{64}$'){throw 'Unable to pin official Ollama image digest'}
 "RAMIO_OLLAMA_IMAGE=$digest" | Set-Content -LiteralPath $settings
}
if(-not(Test-Path -LiteralPath $settings)){throw 'Run scripts/local-ai.ps1 setup first'}
$options=@('compose','--project-name','ramio','--env-file',(Join-Path $root '.env'),'--env-file',$settings,'--file',(Join-Path $root 'compose.yaml'),'--file',(Join-Path $root 'compose.ai.yaml'),'--profile','app','--profile','local-ai')
if($Task -eq 'setup'){
 & $docker @options up -d --wait --wait-timeout 180 ollama
 if($LASTEXITCODE -ne 0){throw 'Ollama runtime failed to start'}
 & $docker @options exec -T ollama ollama pull qwen3:1.7b
 if($LASTEXITCODE -ne 0){throw 'Local model download failed'}
 & $docker @options exec -T ollama ollama create ramio-local -f /etc/ramio/Modelfile
 if($LASTEXITCODE -ne 0){throw 'Local model configuration failed'}
 'enabled' | Set-Content -LiteralPath (Join-Path $root '.tools/local-ai.enabled')
 'Local AI installed. Restart RamIO with scripts/app.ps1 start to connect it.'
} elseif($Task -eq 'unload'){
 & $docker @options exec -T ollama ollama stop ramio-local
}else{
 & $docker @options ps ollama
 & $docker @options exec -T ollama ollama list
}
if($LASTEXITCODE -ne 0){throw 'Local AI operation failed'}
