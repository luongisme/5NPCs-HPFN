# Double-click run.bat to build and open the product, or pass -NoBrowser to skip opening the page.
# NPC-Bot answers /api/ai and passes every other request to the engine, which also serves the built site.
# A part that already runs on its port is used as it is. Double-click stop.bat to stop.
# To allow a public name, set $env:PUBLIC_HOST before you start, for example my-pc.example.ts.net.
# To use a key file from another folder, set $env:NPC_BOT_ENV to its full path. The default is ai\.env.
param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
[int]$pagePort = if ($env:HPFN_PORT) { $env:HPFN_PORT } else { 8096 }
[int]$enginePort = if ($env:HPFN_ENGINE_PORT) { $env:HPFN_ENGINE_PORT } else { 8095 }
$repo = Split-Path $PSScriptRoot -Parent
$engine = Join-Path $repo 'target\npc-bot'

function Test-Port($port) {
  [bool](Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
}

function Start-Part($name, $port, $folder, $command) {
  if (Test-Port $port) { Write-Host "$name already runs on port $port"; return }
  Start-Process powershell.exe -WindowStyle Minimized -WorkingDirectory $folder -ArgumentList @(
    '-NoProfile', '-NoExit', '-Command', "`"`$Host.UI.RawUI.WindowTitle='$name'; $command`"")
  for ($i = 0; $i -lt 60 -and -not (Test-Port $port); $i++) { Start-Sleep -Milliseconds 500 }
  if (-not (Test-Port $port)) { throw "$name did not start. Look at its window." }
  Write-Host "$name runs on port $port"
}

if (-not (Test-Path -LiteralPath (Join-Path $engine 'hpfn-web.exe'))) { throw 'The engine is missing. Run run.bat.' }
if (-not (Test-Path -LiteralPath (Join-Path $repo 'web\index.html')) -or
    -not (Test-Path -LiteralPath (Join-Path $repo 'web\gioi-thieu\index.html'))) { throw 'The site is missing. Run run.bat.' }
if (-not $env:NPC_BOT_ENV) { $env:NPC_BOT_ENV = Join-Path $PSScriptRoot '.env' }
if (-not (Test-Path -LiteralPath $env:NPC_BOT_ENV)) { Write-Warning "$env:NPC_BOT_ENV is missing: the chat is off, the rest works." }
Start-Part 'HPFN engine' $enginePort $engine ".\hpfn-web.exe --bind 127.0.0.1:$enginePort --web ..\..\web --state state"
Start-Part 'NPC-Bot' $pagePort $repo "`$env:ENGINE_URL='http://127.0.0.1:$enginePort'; `$env:AI_PORT='$pagePort'; node --env-file-if-exists=`$env:NPC_BOT_ENV ai/server.mjs"
$address = "http://127.0.0.1:$pagePort/"
# The page address passes this on to the engine, so one answer proves both parts.
$answer = try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 "${address}healthz").Content } catch { '' }
if ($answer -ne 'ok') { throw "Port $pagePort or $enginePort does not answer as HPFN. Close the program that uses it, or set HPFN_PORT and HPFN_ENGINE_PORT." }
if (-not $NoBrowser) { Start-Process $address }
Write-Host "$address Double-click stop.bat to stop."
