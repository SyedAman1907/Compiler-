# =============================================================================
# CYNEX CodeArena - Start Piston Compiler Engine (Windows PowerShell)
# =============================================================================
# Detects Docker Desktop / WSL2 availability. If unavailable, instructs the
# operator to connect to a remote self-hosted Piston Linux server.
#
# Usage: .\compiler-engine\scripts\start-compiler.ps1
# =============================================================================

$ErrorActionPreference = "Stop"
$PISTON_DIR = Resolve-Path "compiler-engine/piston"
$COMPOSE_FILE = Resolve-Path "compiler-engine/docker-compose.yml"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host " CYNEX CodeArena - Piston Compiler Engine Startup" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

# --- Detect Docker Desktop ---
function Test-DockerAvailable {
    try {
        $output = docker version 2>&1
        if ($LASTEXITCODE -eq 0 -and $output -match "Server") {
            return $true
        }
    } catch {
        # Docker not installed or not running
    }
    return $false
}

# --- Detect WSL2 ---
function Test-WSL2Available {
    try {
        $output = wsl --list --verbose 2>&1
        if ($LASTEXITCODE -eq 0 -and $output -match "RUNNING") {
            return $true
        }
    } catch {
        # WSL not installed
    }
    return $false
}

$dockerAvailable = Test-DockerAvailable
$wslAvailable = Test-WSL2Available

Write-Host "Docker Desktop available: $dockerAvailable" -ForegroundColor Gray
Write-Host "WSL2 available: $wslAvailable" -ForegroundColor Gray

if (-not $dockerAvailable -and -not $wslAvailable) {
    Write-Host "`nWARNING: Neither Docker Desktop nor WSL2 is available on this Windows host." -ForegroundColor Yellow
    Write-Host "Piston requires Linux containers and cannot run locally on this machine." -ForegroundColor Yellow
    Write-Host "The CYNEX backend will attempt to connect to a REMOTE self-hosted Piston server." -ForegroundColor Yellow
    Write-Host "Set PISTON_API_URL in .env to point to your remote Piston instance (e.g. http://piston-server:2000/api/v2)." -ForegroundColor Yellow
    Write-Host "Ensure the remote Piston server is deployed on Linux with cgroup v2 enabled." -ForegroundColor Yellow
    Write-Host "`nTo deploy Piston on a remote Linux server:" -ForegroundColor Cyan
    Write-Host "  1. Copy compiler-engine/ to the Linux server" -ForegroundColor Gray
    Write-Host "  2. Run: docker-compose -f compiler-engine/docker-compose.yml up -d" -ForegroundColor Gray
    Write-Host "  3. Install runtimes: cd compiler-engine/piston/cli && npm i && node cli/index.js ppman install cpp python java go rust csharp javascript typescript" -ForegroundColor Gray
    Write-Host "  4. Ensure port 2000 is reachable from the CYNEX backend via private network or authenticated gateway." -ForegroundColor Gray
    Write-Host "`nContinuing with backend startup (compiler endpoints will report remote/unavailable until Piston is reachable)." -ForegroundColor Gray
    exit 0
}

# --- Docker / WSL2 available: start Piston locally ---
Write-Host "`nStarting Piston compiler engine via Docker Compose..." -ForegroundColor Cyan

try {
    docker-compose -f $COMPOSE_FILE up -d
    Write-Host "Piston container started." -ForegroundColor Green
} catch {
    Write-Host "Failed to start Piston via Docker Compose: $_" -ForegroundColor Red
    Write-Host "Falling back to remote Piston configuration." -ForegroundColor Yellow
}

Write-Host "`nWaiting for Piston health endpoint (up to 90 seconds)..." -ForegroundColor Gray
$start = Get-Date
while ((Get-Date) - $start -lt (New-TimeSpan -Seconds 90)) {
    try {
        $response = Invoke-RestMethod -Uri "http://localhost:2000/api/v2/runtimes" -Method Get -TimeoutSec 5 -ErrorAction Stop
        if ($response) {
            Write-Host "Piston is healthy. Runtimes available: $($response.Count)" -ForegroundColor Green
            exit 0
        }
    } catch {
        # Still starting, keep waiting
    }
    Start-Sleep -Seconds 5
}

Write-Host "Piston health check timed out. Check container logs: docker logs cynex-piston-api" -ForegroundColor Red
exit 1
