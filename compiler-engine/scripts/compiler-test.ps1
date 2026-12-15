# =============================================================================
# CYNEX CodeArena - Piston Compiler Test Script (Windows PowerShell)
# =============================================================================
# Sends real execution requests to Piston to verify connectivity.
# Usage: .\compiler-engine\scripts\compiler-test.ps1
# =============================================================================

$ErrorActionPreference = "Continue"
$PISTON_URL = $env:PISTON_API_URL
if (-not $PISTON_URL) {
    $PISTON_URL = "http://localhost:2000/api/v2"
}
$BASE_URL = $PISTON_URL -replace "/api/v2$", ""

Write-Host "CYNEX Piston Compiler Connectivity Test" -ForegroundColor Cyan
Write-Host "Target: $BASE_URL" -ForegroundColor Gray
Write-Host ""

function Test-Execution {
    param($Language, $Version, $Code, $Stdin = "")
    $body = @{
        language = $Language
        version  = $Version
        files    = @(@{ name = "main"; content = $Code })
        stdin    = $Stdin
        compile_timeout = 10000
        run_timeout     = 3000
        compile_memory_limit = -1
        run_memory_limit     = -1
    } | ConvertTo-Json -Depth 4

    try {
        $start = Get-Date
        $response = Invoke-RestMethod -Uri "$BASE_URL/api/v2/execute" -Method Post -ContentType "application/json" -Body $body -TimeoutSec 30 -ErrorAction Stop
        $elapsed = (Get-Date) - $start
        $run = $response.run
        $status = if ($run.status) { $run.status } else { "OK" }
        Write-Host "  [$Language] OK (${elapsed.TotalSeconds}s) status=$status code=$($run.code) stdout='$($run.stdout)' stderr='$($run.stderr)'" -ForegroundColor Green
        return $true
    }
    catch {
        Write-Host "  [$Language] FAILED: $($_.Exception.Message)" -ForegroundColor Red
        return $false
    }
}

# 1. Check runtimes endpoint
try {
    $runtimes = Invoke-RestMethod -Uri "$BASE_URL/api/v2/runtimes" -Method Get -TimeoutSec 10 -ErrorAction Stop
    Write-Host "Runtimes endpoint: OK ($($runtimes.Count) languages)" -ForegroundColor Green
} catch {
    Write-Host "Runtimes endpoint: FAILED - $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "Is Piston running? Start it with: .\compiler-engine\scripts\start-compiler.ps1" -ForegroundColor Yellow
    exit 1
}

Write-Host ""

# 2. Run Hello World tests for each language
$allPassed = $true

# C
if ((Test-Execution -Language "c" -Version "*" -Code '#include <stdio.h>
int main() { printf("Hello, CYNEX!&#xa;"); return 0; }')) { } else { $allPassed = $false }

# C++
if ((Test-Execution -Language "c++" -Version "*" -Code '#include <iostream>
int main() { std::cout << "Hello, CYNEX!" << std::endl; return 0; }')) { } else { $allPassed = $false }

# Python
if ((Test-Execution -Language "python" -Version "*" -Code 'print("Hello, CYNEX!")')) { } else { $allPassed = $false }

# JavaScript
if ((Test-Execution -Language "javascript" -Version "*" -Code 'console.log("Hello, CYNEX!");')) { } else { $allPassed = $false }

# Java
if ((Test-Execution -Language "java" -Version "*" -Code 'public class Main { public static void main(String[] args) { System.out.println("Hello, CYNEX!"); } }')) { } else { $allPassed = $false }

# Go
if ((Test-Execution -Language "go" -Version "*" -Code 'package main
import "fmt"
func main() { fmt.Println("Hello, CYNEX!") }')) { } else { $allPassed = $false }

# Rust
if ((Test-Execution -Language "rust" -Version "*" -Code 'fn main() { println!("Hello, CYNEX!"); }')) { } else { $allPassed = $false }

# C#
if ((Test-Execution -Language "csharp" -Version "*" -Code 'using System;
public class Program { public static void Main() { Console.WriteLine("Hello, CYNEX!"); } }')) { } else { $allPassed = $false }

# TypeScript
if ((Test-Execution -Language "typescript" -Version "*" -Code 'console.log("Hello, CYNEX!");')) { } else { $allPassed = $false }

Write-Host ""
if ($allPassed) {
    Write-Host "All tests PASSED." -ForegroundColor Green
    exit 0
} else {
    Write-Host "Some tests FAILED. Check Piston runtime installations." -ForegroundColor Red
    exit 1
}
