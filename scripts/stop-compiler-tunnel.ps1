$ErrorActionPreference = "SilentlyContinue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "Disabling Railway production compiler execution before closing tunnel..."
railway variables --set "COMPILER_EXECUTION_ENABLED=false" | Out-Null

$cf = Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue
if ($cf) {
  $cf | Stop-Process -Force
  Write-Host "Stopped cloudflared tunnel process(es)."
}

$sshProcs = Get-CimInstance Win32_Process -Filter "Name = 'ssh.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -match "localhost\.run" }
if ($sshProcs) {
  $sshProcs | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Write-Host "Stopped localhost.run SSH tunnel process(es)."
}

$stateFile = Join-Path $root "logs\tunnel-state.json"
@{ provider = "none"; url = $null; healthy = $false; updatedAt = (Get-Date).ToString("o") } | ConvertTo-Json | Set-Content $stateFile
Write-Host "Compiler tunnels stopped."
