@echo off
rem The engine that run.bat starts. Set HPFN_SERVER first to use another one.
if not defined HPFN_SERVER set HPFN_SERVER=http://127.0.0.1:8095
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
