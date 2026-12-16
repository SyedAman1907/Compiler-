$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$dockerBin = "E:\Docker\Desktop\resources\bin"
if ((Test-Path $dockerBin) -and ($env:Path -notlike "*$dockerBin*")) {
  $env:Path = "$dockerBin;$env:Path"
}

Write-Host "Checking Docker Engine..."
docker info | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Error "Docker Engine is not running. Start Docker Desktop first."
  exit 1
}

function Test-PortListening([int]$Port) {
  return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

if (-not (Test-PortListening 4000)) {
  Write-Host "Starting compiler-engine on port 4000..."
  Start-Process -FilePath "npm.cmd" -ArgumentList "run", "--prefix", "compiler-engine", "start" -WorkingDirectory $root -WindowStyle Hidden
} else {
  Write-Host "compiler-engine already listening on port 4000 (skipping duplicate)."
}

if (-not (Test-PortListening 5000) -and -not (Test-PortListening 5173)) {
  Write-Host "Starting backend (5000) and frontend (5173)..."
  Start-Process -FilePath "npm.cmd" -ArgumentList "run", "dev" -WorkingDirectory $root -WindowStyle Hidden
} else {
  Write-Host "Backend/Frontend already listening on 5000/5173 (skipping duplicate)."
}

for ($i = 0; $i -lt 25; $i++) {
  if ((Test-PortListening 4000) -and (Test-PortListening 5000) -and (Test-PortListening 5173)) {
    Write-Host "All services ready: Frontend http://localhost:5173 | Backend http://localhost:5000 | Compiler Engine http://localhost:4000"
    exit 0
  }
  Start-Sleep -Seconds 1
}

Write-Warning "Services started, but one or more ports are still initializing."
