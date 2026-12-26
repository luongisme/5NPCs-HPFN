$ErrorActionPreference = 'Stop'
[int]$pagePort = if ($env:HPFN_PORT) { $env:HPFN_PORT } else { 8096 }
[int]$enginePort = if ($env:HPFN_ENGINE_PORT) { $env:HPFN_ENGINE_PORT } else { 8095 }
$result = 0

function Stop-Part($name, $port, $exe) {
  $owners = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess | Sort-Object -Unique
  if ($null -eq $owners) { Write-Host "$name is not running on port $port."; return }
  foreach ($owner in $owners) {
    $part = Get-CimInstance Win32_Process -Filter "ProcessId = $owner"
    if (-not $part) { Write-Host "$name is not running on port $port."; continue }
    if ($part.Name -ne $exe -or ($exe -eq 'node.exe' -and $part.CommandLine -notlike '*ai/server.mjs*')) {
      Write-Host "Leaving $($part.Name) (PID $owner) on port $port alone."
      $script:result = 1
      continue
    }
    $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($part.ParentProcessId)"
    Stop-Process -Id $owner -ErrorAction Stop
    if ($parent.Name -eq 'powershell.exe' -and $parent.CommandLine -like "*WindowTitle='$name'*") {
      Stop-Process -Id $parent.ProcessId -ErrorAction Stop
    }
    Write-Host "$name stopped on port $port."
  }
}

Stop-Part 'NPC-Bot' $pagePort 'node.exe'
Stop-Part 'HPFN engine' $enginePort 'hpfn-web.exe'
exit $result
