$ErrorActionPreference = "SilentlyContinue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "Disabling Railway production compiler execution before closing tunnel..."
railway variables --set "COMPILER_EXECUTION_ENABLED=false" | Out-Null

$cf = Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue
if ($cf) {
  $cf | Stop-Process -Force
  Write-Host "Stopped cloudflared tunnel process(es)."
} else {
  Write-Host "No running cloudflared process found."
}
