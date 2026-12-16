$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$env:Path = "E:\Cloudflare;E:\Docker\Desktop\resources\bin;" + $env:Path
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$tunnelLog = Join-Path $logDir "cloudflared-tunnel.log"

# 1. Verify Docker Desktop / Engine
docker info 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  $dockerExe = if (Test-Path "E:\Docker\Desktop\Docker Desktop.exe") { "E:\Docker\Desktop\Docker Desktop.exe" } else { "C:\Program Files\Docker\Docker\Docker Desktop.exe" }
  Write-Host "Starting Docker Desktop..."
  Start-Process -FilePath $dockerExe
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 3
    docker info 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { break }
  }
  if ($LASTEXITCODE -ne 0) { throw "Docker Engine failed to become ready." }
}

# 2. Verify 6 compiler runtime images
$imgs = docker images "cynex-compiler-*" --format "{{.Repository}}"
if (($imgs | Measure-Object).Count -lt 6) {
  throw "Missing one or more cynex-compiler-* images. Run npm run docker:build first."
}

# 3. Start compiler-engine on 127.0.0.1:4000 if not listening
$listening4000 = Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue
if (-not $listening4000) {
  Write-Host "Starting compiler-engine on 127.0.0.1:4000..."
  Start-Process -FilePath "npm.cmd" -ArgumentList "run", "--prefix", "compiler-engine", "start" -WorkingDirectory $root -WindowStyle Hidden
  for ($i = 0; $i -lt 15; $i++) {
    Start-Sleep -Seconds 1
    try {
      $h = Invoke-RestMethod -Uri "http://127.0.0.1:4000/health" -TimeoutSec 2
      if ($h.data.healthy) { break }
    } catch {}
  }
}

# 4. Prevent duplicate cloudflared quick tunnel
$existingCf = Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue
if ($existingCf) {
  Write-Host "Stopping existing cloudflared process(es)..."
  $existingCf | Stop-Process -Force
  Start-Sleep -Seconds 1
}

if (Test-Path $tunnelLog) { Remove-Item $tunnelLog -Force }
Write-Host "Starting Cloudflare Quick Tunnel -> http://127.0.0.1:4000..."
Start-Process -FilePath "cloudflared.exe" -ArgumentList "tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:4000", "--logfile", $tunnelLog -WindowStyle Hidden

$tunnelUrl = $null
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 1
  if (Test-Path $tunnelLog) {
    $m = Select-String -Path $tunnelLog -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" | Select-Object -First 1
    if ($m) {
      $tunnelUrl = $m.Matches[0].Value
      break
    }
  }
}
if (-not $tunnelUrl) { throw "Timed out waiting for Cloudflare Quick Tunnel URL." }

# 5. Verify tunnel HTTPS endpoint
$pubHealth = Invoke-RestMethod -Uri "$tunnelUrl/health" -TimeoutSec 10
if (-not $pubHealth.data.healthy) { throw "Tunnel health check failed at $tunnelUrl/health" }

# 6. Update Railway COMPILER_ENGINE_URL if changed
$rv = railway variables --json | ConvertFrom-Json
if ($rv.COMPILER_ENGINE_URL -ne $tunnelUrl) {
  $apiKey = (Select-String -Path "compiler-engine\.env" -Pattern "^COMPILER_ENGINE_API_KEY=(.+)$").Matches.Groups[1].Value.Trim()
  railway variables --set "COMPILER_PROVIDER=docker" --set "COMPILER_ENGINE_URL=$tunnelUrl" --set "COMPILER_ENGINE_API_KEY=$apiKey" --set "COMPILER_MAX_CONCURRENT_CONTAINERS=2" | Out-Null
  Write-Host "Updated Railway COMPILER_ENGINE_URL -> $tunnelUrl"
} else {
  Write-Host "Railway COMPILER_ENGINE_URL already matches $tunnelUrl"
}

Write-Host "Tunnel Online: $tunnelUrl -> http://127.0.0.1:4000"
