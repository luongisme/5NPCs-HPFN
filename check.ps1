$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath (Join-Path $PSScriptRoot 'dashboard')
try {
    npm.cmd test
    if ($LASTEXITCODE -ne 0) { throw 'Tests failed' }
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
} finally {
    Pop-Location
}
