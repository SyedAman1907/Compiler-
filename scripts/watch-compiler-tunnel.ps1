param(
  [int]$IntervalSeconds = 30,
  [int]$MaxConsecutiveFailures = 3
)

$ErrorActionPreference = "SilentlyContinue"
$root = Split-Path -Parent $PSScriptRoot
$stateFile = Join-Path $root "logs\tunnel-state.json"
$failures = 0

Write-Host "Starting compiler tunnel watchdog (interval=${IntervalSeconds}s, maxFailures=$MaxConsecutiveFailures)..."

while ($true) {
  Start-Sleep -Seconds $IntervalSeconds
  $healthy = $false

  if (Test-Path $stateFile) {
    $st = Get-Content $stateFile -Raw | ConvertFrom-Json
    if ($st.url) {
      try {
        $h = Invoke-RestMethod -Uri "$($st.url)/health" -TimeoutSec 8
        $healthy = [bool]$h.data.healthy
      } catch {
        $healthy = $false
      }
    }
  }

  if ($healthy) {
    $failures = 0
    continue
  }

  $failures++
  Write-Warning "Tunnel health check failed ($failures/$MaxConsecutiveFailures). Attempting failover/reconnect..."
  try {
    & (Join-Path $PSScriptRoot "start-compiler-tunnel.ps1")
    $failures = 0
  } catch {
    Write-Warning "Reconnect attempt $failures failed: $_"
    if ($failures -ge $MaxConsecutiveFailures) {
      Write-Warning "Max consecutive failures reached. Disabling Railway compiler execution (HTTP 503) and stopping watchdog."
      railway variables --set "COMPILER_EXECUTION_ENABLED=false" | Out-Null
      break
    }
  }
}
