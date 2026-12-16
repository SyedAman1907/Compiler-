$ErrorActionPreference = "Stop"
$langs = @("c", "cpp", "java", "python", "javascript", "ml")
foreach ($lang in $langs) {
  Write-Host "Building cynex-compiler-${lang}:latest..."
  docker build -t "cynex-compiler-${lang}:latest" ".\compiler-engine\runtimes\${lang}"
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
Write-Host "All 6 CYNEX compiler runtime images built."
