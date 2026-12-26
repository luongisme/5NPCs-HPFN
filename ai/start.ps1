# Opens the whole product on this machine at one address. Double-click npc-bot.bat.
# NPC-Bot answers /api/ai and passes every other request to the engine, which also serves the built site.
# A part that already runs on its port is used as it is. Close the two windows to stop.
# To allow a public name, set $env:PUBLIC_HOST before you start, for example my-pc.example.ts.net.
# To use a key file from another folder, set $env:NPC_BOT_ENV to its full path. The default is ai\.env.
$ErrorActionPreference = 'Stop'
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

if (-not (Test-Path (Join-Path $engine 'hpfn-web.exe'))) { throw "The engine is missing: build hpfn-web (README.md) and copy it to $engine" }
if (-not (Test-Path (Join-Path $repo 'web\gioi-thieu\index.html'))) { throw 'The site is not built yet: run check.ps1 first.' }
if (-not $env:NPC_BOT_ENV) { $env:NPC_BOT_ENV = Join-Path $PSScriptRoot '.env' }
if (-not (Test-Path -LiteralPath $env:NPC_BOT_ENV)) { Write-Warning "$env:NPC_BOT_ENV is missing: the chat is off, the rest works." }
Start-Part 'HPFN engine' 8095 $engine '.\hpfn-web.exe --bind 127.0.0.1:8095 --web ..\..\web --state state --threads 15'
Start-Part 'NPC-Bot' 8096 $repo "`$env:ENGINE_URL='http://127.0.0.1:8095'; `$env:AI_PORT='8096'; node --env-file-if-exists=`$env:NPC_BOT_ENV ai/server.mjs"
Start-Process 'http://127.0.0.1:8096/'
