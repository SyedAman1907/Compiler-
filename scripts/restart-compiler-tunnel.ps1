$ErrorActionPreference = "Stop"
& (Join-Path $PSScriptRoot "stop-compiler-tunnel.ps1")
Start-Sleep -Seconds 2
& (Join-Path $PSScriptRoot "start-compiler-tunnel.ps1")
