@echo off
rem Double-click to launch TaskBoard (no console window left open)
rem Installs missing dependencies first (node_modules is gitignored, so a fresh machine has none)
cd /d "%~dp0"
set "ELECTRON_EXE=%~dp0node_modules\electron\dist\electron.exe"

if exist "%ELECTRON_EXE%" goto launch

echo TaskBoard dependencies are missing, installing...
where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js / npm not found. Install Node.js from https://nodejs.org first.
  pause
  exit /b 1
)

if not exist "%~dp0node_modules\electron\package.json" (
  call npm ci
  if errorlevel 1 (
    echo [ERROR] npm ci failed.
    pause
    exit /b 1
  )
)

rem Electron's postinstall sometimes skips downloading the binary; run it explicitly
if not exist "%ELECTRON_EXE%" node "%~dp0node_modules\electron\install.js"

if not exist "%ELECTRON_EXE%" (
  echo [ERROR] Electron binary download failed. Check network / proxy and retry.
  pause
  exit /b 1
)

:launch
start "" "%ELECTRON_EXE%" "%~dp0."
