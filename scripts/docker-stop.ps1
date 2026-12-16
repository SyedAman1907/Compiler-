$ErrorActionPreference = "Stop"
docker compose -f docker-compose.yml down
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host "Compiler engine stopped."
