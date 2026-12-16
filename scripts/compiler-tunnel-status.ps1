$ErrorActionPreference = "SilentlyContinue"
$root = Split-Path -Parent $PSScriptRoot
$env:Path = "E:\Cloudflare;E:\Docker\Desktop\resources\bin;" + $env:Path

docker info 2>$null | Out-Null
Write-Host "Docker Engine: $(if ($LASTEXITCODE -eq 0) { 'Running' } else { 'Offline' })"

$cf = Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue
$sshProcs = Get-CimInstance Win32_Process -Filter "Name = 'ssh.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -match "localhost\.run" }

Write-Host "Cloudflare Tunnel: $(if ($cf) { 'Running (PID ' + ($cf.Id -join ',') + ')' } else { 'Stopped' })"
Write-Host "SSH Fallback (localhost.run): $(if ($sshProcs) { 'Running (PID ' + ($sshProcs.ProcessId -join ',') + ')' } else { 'Stopped' })"

$stateFile = Join-Path $root "logs\tunnel-state.json"
if (Test-Path $stateFile) {
  $st = Get-Content $stateFile -Raw | ConvertFrom-Json
  if ($st.url) {
    Write-Host "Active Provider: $($st.provider) | URL: $($st.url)"
    try {
      $h = Invoke-RestMethod -Uri "$($st.url)/health" -TimeoutSec 6
      Write-Host "Tunnel Health: $($h.data.healthy)"
    } catch {
      Write-Host "Tunnel Health: Unreachable"
    }
  }
}

try {
  $prod = (Invoke-RestMethod -Uri "https://compiler-production-91fef1f5.up.railway.app/api/compiler/health" -TimeoutSec 8).data
  Write-Host "Railway Compiler Status: $($prod.statusLabel) (healthy=$($prod.healthy), executionEnabled=$($prod.executionEnabled))"
} catch {
  Write-Host "Railway Compiler Status: Unreachable"
}
