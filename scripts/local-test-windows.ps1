$ErrorActionPreference = "Stop"

$RootDir = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $RootDir

$ApiAddr = if ($env:GARDEN_API_ADDR) { $env:GARDEN_API_ADDR } else { ":8791" }
$FrontendHost = if ($env:GARDEN_FRONTEND_HOST) { $env:GARDEN_FRONTEND_HOST } else { "127.0.0.1" }
$FrontendPort = if ($env:GARDEN_FRONTEND_PORT) { $env:GARDEN_FRONTEND_PORT } else { "5173" }
$DbPath = if ($env:GARDEN_DB_PATH) { $env:GARDEN_DB_PATH } else { "data/garden.db" }

function Require-Command($Name) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "Missing required command: $Name"
  }
}

Require-Command "go"
Require-Command "npm"

$GoCommand = (Get-Command "go").Source
$NpmCommand = (Get-Command "npm").Source

if (-not (Test-Path "node_modules")) {
  Write-Host "Installing frontend dependencies..."
  npm install
}

$DbDir = Split-Path $DbPath
if ($DbDir -and -not (Test-Path $DbDir)) {
  New-Item -ItemType Directory -Force -Path $DbDir | Out-Null
}

$env:GARDEN_API_ADDR = $ApiAddr
$env:GARDEN_DB_PATH = $DbPath

Write-Host "Starting Garden API on $ApiAddr..."
$ApiProcess = Start-Process -FilePath $GoCommand -ArgumentList @("run", "./cmd/server") -NoNewWindow -PassThru

Write-Host "Starting Vite frontend on http://${FrontendHost}:${FrontendPort}/..."
$UiProcess = Start-Process -FilePath $NpmCommand -ArgumentList @("run", "dev", "--", "--host", $FrontendHost, "--port", $FrontendPort) -NoNewWindow -PassThru

Write-Host ""
Write-Host "Garden Design Workbench is starting:"
Write-Host "  Frontend: http://${FrontendHost}:${FrontendPort}/"
Write-Host "  Backend:  http://127.0.0.1$ApiAddr"
Write-Host "  Database: $DbPath"
Write-Host ""
Write-Host "Press Ctrl+C to stop both processes."

try {
  while (-not $ApiProcess.HasExited -and -not $UiProcess.HasExited) {
    Start-Sleep -Seconds 1
    $ApiProcess.Refresh()
    $UiProcess.Refresh()
  }
} finally {
  foreach ($Process in @($ApiProcess, $UiProcess)) {
    if ($Process -and -not $Process.HasExited) {
      Stop-Process -Id $Process.Id -Force
    }
  }
}
