$ErrorActionPreference = "Stop"
$res = Invoke-RestMethod -Uri "http://localhost:4000/health"
$res | ConvertTo-Json -Depth 5
