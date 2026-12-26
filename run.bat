@echo off
cd /d "%~dp0landing"
if not exist node_modules call npm install
if errorlevel 1 (
    pause
    exit /b 1
)
cd /d "%~dp0dashboard"
if not exist node_modules call npm install
if errorlevel 1 (
    pause
    exit /b 1
)
call npm run dev -- --open
