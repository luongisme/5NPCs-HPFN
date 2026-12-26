@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ai\start.ps1"
if errorlevel 1 pause
