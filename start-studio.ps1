$env:PORT = "30000"
Write-Host "Starting Shio-machi Studio at http://127.0.0.1:30000 ..." -ForegroundColor Cyan
node "$PSScriptRoot\studio\server\index.mjs"
