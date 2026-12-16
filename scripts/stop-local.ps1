$ErrorActionPreference = "SilentlyContinue"
$ports = @(4000, 5000, 5173)
$killed = @()

foreach ($port in $ports) {
  $conns = Get-NetTCPConnection -LocalPort $port -State Listen
  foreach ($c in $conns) {
    if ($c.OwningProcess -and ($killed -notcontains $c.OwningProcess)) {
      Write-Host "Stopping process PID $($c.OwningProcess) on port $port..."
      Stop-Process -Id $c.OwningProcess -Force
      $killed += $c.OwningProcess
    }
  }
}

if ($killed.Count -eq 0) {
  Write-Host "No CYNEX CodeArena local processes were listening on ports 4000, 5000, or 5173."
} else {
  Write-Host "Stopped $($killed.Count) process(es)."
}
