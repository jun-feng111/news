# Keep local Ollama alive and hold an SSH reverse tunnel:
#   Aliyun ECS 127.0.0.1:11435  ->  this laptop 127.0.0.1:11434 (Ollama OpenAI-compatible API)
# Used by E:\news ai-proxy as the local fallback model (local-qwen3.5-4b).
# Started at logon by scheduled task "NewsOllamaTunnel" (or run manually).

$ErrorActionPreference = 'SilentlyContinue'
$ollama = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
$sshExe = Join-Path $env:SystemRoot 'System32\OpenSSH\ssh.exe'
if (-not (Test-Path -LiteralPath $sshExe)) { $sshExe = 'ssh.exe' }
$log = Join-Path $env:TEMP 'news-ollama-tunnel.log'

function Write-Log([string]$msg) {
  try { Add-Content -LiteralPath $log -Value ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg) -Encoding utf8 } catch {}
}

Write-Log "keepalive loop started (pid=$PID)"
while ($true) {
  # 1) make sure Ollama is listening on 127.0.0.1:11434
  $up = $false
  try {
    $r = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/version' -TimeoutSec 3
    if ($r.version) { $up = $true }
  } catch {}
  if (-not $up) {
    if (Test-Path -LiteralPath $ollama) {
      Start-Process -FilePath $ollama -ArgumentList 'serve' -WindowStyle Hidden
      Write-Log 'ollama not running, started: ollama serve'
      Start-Sleep -Seconds 6
    } else {
      Write-Log "ollama exe not found: $ollama"
    }
  }

  # 2) hold the reverse tunnel; ssh blocks here until the connection drops
  Write-Log 'opening ssh reverse tunnel 127.0.0.1:11435 -> 127.0.0.1:11434'
  & $sshExe -N -T -o ExitOnForwardFailure=yes -o ServerAliveInterval=20 -o ServerAliveCountMax=3 -R 127.0.0.1:11435:127.0.0.1:11434 news
  $code = $LASTEXITCODE
  Write-Log "tunnel exited (code=$code), retry in 8s"
  Start-Sleep -Seconds 8
}
