@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ai\stop.ps1"
if errorlevel 1 (
    pause
    exit /b 1
)
timeout /t 4 >nul 2>nul
exit /b 0
