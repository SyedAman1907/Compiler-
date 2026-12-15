# =============================================================================
# CYNEX CodeArena - Stop Piston Compiler Engine (Windows PowerShell)
# =============================================================================
# Usage: .\compiler-engine\scripts\stop-compiler.ps1
# =============================================================================

$ErrorActionPreference = "Continue"
$COMPOSE_FILE = Resolve-Path "compiler-engine/docker-compose.yml"

Write-Host "Stopping CYNEX Piston Compiler Engine..." -ForegroundColor Cyan

try {
    docker-compose -f $COMPOSE_FILE down
    Write-Host "Piston container stopped." -ForegroundColor Green
} catch {
    Write-Host "Could not stop via Docker Compose (Docker may not be available): $_" -ForegroundColor Yellow
}

# Also try to stop the container directly
try {
    docker stop cynex-piston-api 2>$null
    docker rm cynex-piston-api 2>$null
    Write-Host "Piston container removed." -ForegroundColor Green
} catch {
    # Ignore
}

Write-Host "Done." -ForegroundColor Gray
