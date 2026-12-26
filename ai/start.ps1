# Opens the website with the NPC-Bot tab on this machine. Double-click npc-bot.bat.
# A part that already runs on its port is used as it is. Close the three windows to stop.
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

if (-not (Test-Path (Join-Path $PSScriptRoot '.env'))) { Write-Warning 'ai\.env is missing: the chat is off, the rest works.' }
Start-Part 'HPFN engine' 8095 $engine '.\hpfn-web.exe --bind 127.0.0.1:8095 --web web-final --state state --threads 8'
Start-Part 'NPC-Bot' 8096 $repo "`$env:ENGINE_URL='http://127.0.0.1:8095'; `$env:AI_PORT='8096'; node --env-file-if-exists=ai/.env ai/server.mjs"
# The packed site, not the dev server: that one reloads the page after the tab or the
# computer slept, and the chat would be lost.
Start-Part 'HPFN website' 5183 (Join-Path $repo 'dashboard') "`$env:HPFN_SERVER='http://127.0.0.1:8095'; `$env:NPC_BOT_URL='http://127.0.0.1:8096'; npx.cmd vite build --outDir ../target/npc-bot/site --emptyOutDir; npx.cmd vite preview --outDir ../target/npc-bot/site --port 5183 --strictPort --host 127.0.0.1"
Start-Process 'http://127.0.0.1:5183/'
