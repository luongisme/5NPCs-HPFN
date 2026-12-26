@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" || goto failed
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ai\start.ps1" %* || goto failed
exit /b 0

:failed
pause
exit /b 1
