@echo off
rem Double-click to launch TaskBoard (no console window left open)
cd /d "%~dp0"
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
