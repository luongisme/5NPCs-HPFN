$ErrorActionPreference = 'Stop'
# The dashboard build empties web/, so the landing page is built after it.
foreach ($site in 'dashboard', 'landing') {
    Push-Location -LiteralPath (Join-Path $PSScriptRoot $site)
    try {
        npm.cmd test
        if ($LASTEXITCODE -ne 0) { throw "Tests failed: $site" }
        npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw "Build failed: $site" }
    } finally {
        Pop-Location
    }
}
