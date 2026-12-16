$ErrorActionPreference = "SilentlyContinue"
$root = Split-Path -Parent $PSScriptRoot
$env:Path = "E:\Cloudflare;E:\Docker\Desktop\resources\bin;" + $env:Path

docker info 2>$null | Out-Null
Write-Host "Docker Engine: $(if ($LASTEXITCODE -eq 0) { 'Running' } else { 'Offline' })"

$cf = Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue
Write-Host "cloudflared Process: $(if ($cf) { 'Running (PID ' + ($cf.Id -join ',') + ')' } else { 'Stopped' })"

$log = Join-Path $root "logs\cloudflared-tunnel.log"
if (Test-Path $log) {
  $m = Select-String -Path $log -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" | Select-Object -First 1
  if ($m) {
    $url = $m.Matches[0].Value
    Write-Host "Tunnel URL: $url"
    try {
      $h = Invoke-RestMethod -Uri "$url/health" -TimeoutSec 5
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
