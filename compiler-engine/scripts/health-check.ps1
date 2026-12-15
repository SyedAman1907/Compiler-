# =============================================================================
# CYNEX CodeArena - Piston Compiler Health Check (Windows PowerShell)
# =============================================================================
# Usage: .\compiler-engine\scripts\health-check.ps1
# =============================================================================

$ErrorActionPreference = "Continue"
$PISTON_URL = $env:PISTON_API_URL
if (-not $PISTON_URL) {
    $PISTON_URL = "http://localhost:2000/api/v2"
}
# Strip trailing /api/v2 if present, use base URL for health
$BASE_URL = $PISTON_URL -replace "/api/v2$", ""

Write-Host "CYNEX Piston Compiler Health Check" -ForegroundColor Cyan
Write-Host "Target: $BASE_URL" -ForegroundColor Gray
Write-Host ""

try {
    $runtimes = Invoke-RestMethod -Uri "$BASE_URL/api/v2/runtimes" -Method Get -TimeoutSec 10 -ErrorAction Stop
    Write-Host "Piston API: ONLINE" -ForegroundColor Green
    Write-Host "Installed runtimes: $($runtimes.Count)" -ForegroundColor Gray

    $langs = @("c", "c++", "java", "python", "javascript", "typescript", "go", "rust", "csharp", "sqlite3")
    $found = @{}
    foreach ($rt in $runtimes) {
        $found[$rt.language] = $rt.version
    }

    foreach ($lang in $langs) {
        if ($found.ContainsKey($lang)) {
            Write-Host "  $lang : $($found[$lang])" -ForegroundColor Gray
        } else {
            Write-Host "  $lang : NOT INSTALLED" -ForegroundColor Yellow
        }
    }
}
catch {
    Write-Host "Piston API: OFFLINE or UNREACHABLE" -ForegroundColor Red
    Write-Host "Error: $($_.Exception.Message)" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "Troubleshooting:" -ForegroundColor Cyan
    Write-Host "  1. Ensure Piston is running: docker ps | grep piston" -ForegroundColor Gray
    Write-Host "  2. Check PISTON_API_URL in .env matches the Piston server address." -ForegroundColor Gray
    Write-Host "  3. For remote Piston, verify network connectivity and authentication." -ForegroundColor Gray
    Write-Host "  4. Start Piston locally: .\compiler-engine\scripts\start-compiler.ps1" -ForegroundColor Gray
    exit 1
}
