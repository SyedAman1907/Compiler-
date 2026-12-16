$ErrorActionPreference = "Stop"
docker compose -f docker-compose.yml up -d --build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host "Compiler engine started on http://localhost:4000"
