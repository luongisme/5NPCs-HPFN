$ErrorActionPreference = 'Stop'
[int]$pagePort = if ($env:HPFN_PORT) { $env:HPFN_PORT } else { 8096 }
[int]$enginePort = if ($env:HPFN_ENGINE_PORT) { $env:HPFN_ENGINE_PORT } else { 8095 }
$running = Get-NetTCPConnection -State Listen -LocalPort $enginePort -ErrorAction SilentlyContinue
if ($running -and (Get-NetTCPConnection -State Listen -LocalPort $pagePort -ErrorAction SilentlyContinue)) {
    Write-Host 'The product is already running.'
    exit 0
}

Set-Location -LiteralPath $PSScriptRoot
$node = 'missing'
if (Get-Command node.exe -ErrorAction SilentlyContinue) {
    $node = node.exe --version
    if ($LASTEXITCODE -ne 0) { throw 'Node version check failed. See https://nodejs.org' }
}
if ($node -notmatch '^v(\d+\.\d+)' -or [version]$Matches[1] -lt [version]'24.2') {
    throw "Node 24.2 or later required (found: $node). See https://nodejs.org"
}
Write-Host "Node $node ready."

function Get-Stamp($path) {
    (Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue).LastWriteTimeUtc
}

function Test-EngineChange($stamp) {
    if (-not $stamp) { return $true }
    Get-ChildItem -LiteralPath 'Cargo.toml','Cargo.lock','src','planner','vendor' -File -Recurse -Force |
        Where-Object { $_.LastWriteTimeUtc -gt $stamp -and ($_.Extension -eq '.rs' -or $_.Name -in 'Cargo.toml','Cargo.lock') } |
        Select-Object -First 1
}

$exe = 'target\npc-bot\hpfn-web.exe'
if ($running -or -not (Test-EngineChange (Get-Stamp $exe))) {
    Write-Host 'Engine ready.'
} else {
    $help = 'Engine needs cargo and rustc 1.90 or later (https://rustup.rs) and Visual Studio Build Tools, workload Desktop development with C++.'
    if (-not (Get-Command cargo.exe -ErrorAction SilentlyContinue) -or
        -not (Get-Command rustc.exe -ErrorAction SilentlyContinue)) { throw $help }
    $rust = rustc --version
    if ($LASTEXITCODE -ne 0 -or $rust -notmatch '^rustc (\d+\.\d+)' -or [version]$Matches[1] -lt [version]'1.90') { throw $help }
    Write-Host 'Building engine (a few minutes the first time).'
    $flags = $env:RUSTFLAGS
    try {
        $env:RUSTFLAGS = '-C target-cpu=native'
        $fast = $false
        if (Get-Command rustup.exe -ErrorAction SilentlyContinue) {
            $chains = rustup toolchain list
            if ($LASTEXITCODE -eq 0 -and $chains -match '^nightly-x86_64-pc-windows-msvc(\s|$)') {
                cargo +nightly build --release --locked --features simd --target x86_64-pc-windows-msvc --target-dir target --bin hpfn-web
                $fast = $LASTEXITCODE -eq 0
            }
        }
        if (-not $fast) {
            Write-Host 'Building without SIMD. Search is slower but results stay valid.'
            cargo build --release --locked --target x86_64-pc-windows-msvc --target-dir target --bin hpfn-web
            if ($LASTEXITCODE -ne 0) { throw "Engine build failed. $help" }
        }
    } finally {
        $env:RUSTFLAGS = $flags
    }
    $null = New-Item -ItemType Directory -Force -Path 'target\npc-bot'
    Copy-Item -LiteralPath 'target\x86_64-pc-windows-msvc\release\hpfn-web.exe' -Destination $exe -Force
    (Get-Item -LiteralPath $exe).LastWriteTime = Get-Date
}

function Test-SiteChange($folders, $stamp) {
    foreach ($item in Get-ChildItem -LiteralPath $folders -Force) {
        if ($item.PSIsContainer) {
            if ($item.Name -in 'node_modules','.vite','e2e-results','dist' -or $item.FullName -eq "$PSScriptRoot\dashboard\e2e") { continue }
            if (Test-SiteChange $item.FullName $stamp) { return $true }
        } elseif ($item.LastWriteTimeUtc -gt $stamp) { return $true }
    }
    return $false
}

$sites = 'dashboard','landing'
$dashboard = Get-Stamp 'web\index.html'
$landing = Get-Stamp 'web\gioi-thieu\index.html'
$older = if ($dashboard -lt $landing) { $dashboard } else { $landing }
# The dashboard also bundles the sample order.
if ($older -and -not (Test-SiteChange ($sites + 'data\sample') $older)) {
    Write-Host 'Site ready.'
    exit 0
}
Write-Host 'Building dashboard and landing (a few minutes the first time).'
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { throw 'Site build needs npm.cmd. See https://nodejs.org' }
# Install both first. The dashboard build empties web/, so landing must come last.
foreach ($step in 'ci','build') {
    foreach ($site in $sites) {
        Set-Location -LiteralPath (Join-Path $PSScriptRoot $site)
        if ($step -eq 'ci') {
            $installed = Get-Stamp 'node_modules\.package-lock.json'
            if ($installed -and $installed -ge (Get-Stamp 'package-lock.json')) { continue }
            npm.cmd ci
        } else {
            npm.cmd run build
        }
        if ($LASTEXITCODE -ne 0) { throw "Site step failed: $site npm $step" }
    }
}
