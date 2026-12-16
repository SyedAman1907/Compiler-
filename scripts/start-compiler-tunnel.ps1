param(
  [switch]$PreferSshFallback
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$env:Path = "E:\Cloudflare;E:\Docker\Desktop\resources\bin;" + $env:Path
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$cfLog = Join-Path $logDir "cloudflared-tunnel.log"
$sshLog = Join-Path $logDir "localhost-run-tunnel.log"
$stateFile = Join-Path $logDir "tunnel-state.json"

function Stop-TunnelProcesses {
  Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -Filter "Name = 'ssh.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match "localhost\.run" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Test-TunnelEndpoint([string]$Url) {
  try {
    $uri = [Uri]$Url
    $doh = Invoke-RestMethod -Uri "https://cloudflare-dns.com/dns-query?name=$($uri.Host)&type=A" -Headers @{ accept = "application/dns-json" } -TimeoutSec 6
    if ($doh.Status -ne 0) { return $false }
  } catch {
    # Fallback to local DNS check via HTTP request below
  }
  try {
    $pubHealth = Invoke-RestMethod -Uri "$Url/health" -TimeoutSec 10
    return [bool]$pubHealth.data.healthy
  } catch {
    return $false
  }
}

# 1. Verify Docker Desktop / Engine
$ErrorActionPreference = "Continue"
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
$ErrorActionPreference = "Stop"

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

# 4. Prevent duplicate tunnel processes
Stop-TunnelProcesses
Start-Sleep -Seconds 1

$tunnelUrl = $null
$activeProvider = $null

# 5. Primary: Cloudflare Quick Tunnel
if (-not $PreferSshFallback -and (Get-Command "cloudflared.exe" -ErrorAction SilentlyContinue)) {
  if (Test-Path $cfLog) { Remove-Item $cfLog -Force }
  Write-Host "[Primary] Starting Cloudflare Quick Tunnel -> http://127.0.0.1:4000..."
  Start-Process -FilePath "cloudflared.exe" -ArgumentList "tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:4000", "--logfile", $cfLog -WindowStyle Hidden

  $cfUrl = $null
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Path $cfLog) {
      $m = Select-String -Path $cfLog -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" | Select-Object -First 1
      if ($m) { $cfUrl = $m.Matches[0].Value; break }
    }
  }

  if ($cfUrl) {
    Write-Host "[Primary] Verifying DNS & HTTPS for $cfUrl..."
    for ($i = 0; $i -lt 4; $i++) {
      if (Test-TunnelEndpoint $cfUrl) {
        $tunnelUrl = $cfUrl
        $activeProvider = "cloudflare"
        break
      }
      Start-Sleep -Seconds 4
    }
  }

  if (-not $tunnelUrl) {
    Write-Warning "[Primary] Cloudflare Quick Tunnel DNS/HTTPS unavailable. Failing over to localhost.run SSH..."
    Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  }
}

# 6. Secondary: localhost.run SSH Tunnel
if (-not $tunnelUrl) {
  if (Test-Path $sshLog) { Remove-Item $sshLog -Force }
  Write-Host "[Secondary] Starting localhost.run SSH Tunnel -> http://127.0.0.1:4000..."
  $sshArgs = "-T -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes -R 80:127.0.0.1:4000 nokey@localhost.run"
  Start-Process -FilePath "ssh.exe" -ArgumentList $sshArgs -RedirectStandardOutput $sshLog -RedirectStandardError (Join-Path $logDir "localhost-run-err.log") -WindowStyle Hidden

  $sshUrl = $null
  for ($i = 0; $i -lt 25; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Path $sshLog) {
      $m = Select-String -Path $sshLog -Pattern "https://[a-z0-9.-]+\.(lhr\.life|localhost\.run)" | Select-Object -First 1
      if ($m) { $sshUrl = $m.Matches[0].Value; break }
    }
  }

  if ($sshUrl -and (Test-TunnelEndpoint $sshUrl)) {
    $tunnelUrl = $sshUrl
    $activeProvider = "localhost.run"
  } else {
    Write-Warning "[Secondary] localhost.run SSH tunnel failed verification."
    Stop-TunnelProcesses
  }
}

# 7. Final fallback: Disable Railway execution (HTTP 503) if no tunnel is available
if (-not $tunnelUrl) {
  Write-Warning "[Fallback] No secure tunnel available. Disabling Railway compiler execution (HTTP 503)."
  railway variables --set "COMPILER_EXECUTION_ENABLED=false" | Out-Null
  @{ provider = "none"; url = $null; healthy = $false; updatedAt = (Get-Date).ToString("o") } | ConvertTo-Json | Set-Content $stateFile
  throw "All tunnel providers failed. Railway compiler execution safely disabled."
}

@{ provider = $activeProvider; url = $tunnelUrl; healthy = $true; updatedAt = (Get-Date).ToString("o") } | ConvertTo-Json | Set-Content $stateFile

# 8. Sync Railway COMPILER_ENGINE_URL only if changed
$rv = railway variables --json | ConvertFrom-Json
if ($rv.COMPILER_ENGINE_URL -ne $tunnelUrl) {
  $apiKey = (Select-String -Path "compiler-engine\.env" -Pattern "^COMPILER_ENGINE_API_KEY=(.+)$").Matches.Groups[1].Value.Trim()
  $allowlist = if ($rv.COMPILER_DEMO_ALLOWLIST) { $rv.COMPILER_DEMO_ALLOWLIST } else { "24091A0501,admin@rgmcet.edu.in,EMP1001,faculty.test@rgmcet.edu.in" }
  railway variables --set "COMPILER_PROVIDER=docker" --set "COMPILER_ENGINE_URL=$tunnelUrl" --set "COMPILER_ENGINE_API_KEY=$apiKey" --set "COMPILER_MAX_CONCURRENT_CONTAINERS=2" --set "COMPILER_DEMO_ALLOWLIST=$allowlist" | Out-Null
  Write-Host "Updated Railway COMPILER_ENGINE_URL -> $tunnelUrl (provider=$activeProvider)"
} else {
  Write-Host "Railway COMPILER_ENGINE_URL already matches $tunnelUrl"
}

Write-Host "Tunnel Online [$activeProvider]: $tunnelUrl -> http://127.0.0.1:4000"
