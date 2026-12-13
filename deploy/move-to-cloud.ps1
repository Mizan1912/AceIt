# Copies everything from this laptop's AceIt database (and the files under
# storage/) into your cloud database. Run once, before you set the password
# on the cloud server. Safe to repeat: it replaces the cloud copy each time.
#
#   1. Put your Neon connection string in deploy\cloud.env as one line:
#        CLOUD_DATABASE_URL=postgresql://...
#      (this file is never committed; never paste it in chat)
#   2. With Docker Desktop and the local database running:
#        powershell -ExecutionPolicy Bypass -File deploy\move-to-cloud.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$envFile = Join-Path $PSScriptRoot "cloud.env"
if (-not (Test-Path $envFile)) { throw "Create deploy\cloud.env first (see the top of this script)." }
$line = Get-Content $envFile | Where-Object { $_ -match '^CLOUD_DATABASE_URL=' } | Select-Object -First 1
if (-not $line) { throw "deploy\cloud.env needs a line CLOUD_DATABASE_URL=..." }
$cloud = $line.Substring("CLOUD_DATABASE_URL=".Length).Trim()

$dump = Join-Path $root "backups\move-to-cloud.dump"
New-Item -ItemType Directory -Force (Split-Path $dump) | Out-Null
Write-Host "1/3 Saving the laptop database..."
docker exec aceit-db-1 pg_dump -U studyos -d studyos --format=custom --no-owner --no-privileges -f /tmp/move.dump
docker cp aceit-db-1:/tmp/move.dump $dump
Write-Host "2/3 Loading it into the cloud database..."
docker run --rm -e CLOUD="$cloud" -v "$(Split-Path $dump):/in" postgres:18 `
  sh -c 'pg_restore --clean --if-exists --no-owner --no-privileges -d "$CLOUD" /in/move-to-cloud.dump'
Write-Host "3/3 Copying your files (papers, uploads, pictures) into the cloud database..."
Push-Location (Join-Path $root "backend")
$env:DATABASE_URL = $cloud
pnpm -s files:to-db
Remove-Item Env:DATABASE_URL
Pop-Location
Write-Host "Done. Your cloud server now has everything from this laptop."
