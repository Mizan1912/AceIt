# Makes two files in D:\AceIt\exports to move your StudyOS data to the server:
#   studyos-<date>.dump        your whole database (progress, papers, answers, ...)
#   storage-<date>.tar.gz      your uploaded files (library, figures, characters)
# Nothing is sent anywhere; you copy these two files yourself (docs/HOSTING.md).
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "exports"
New-Item -ItemType Directory -Force $out | Out-Null
$day = Get-Date -Format "yyyy-MM-dd"
$dump = Join-Path $out "studyos-$day.dump"
docker exec aceit-db-1 pg_dump -U studyos -d studyos -Fc -f /tmp/studyos.dump
docker cp aceit-db-1:/tmp/studyos.dump $dump
docker exec aceit-db-1 sh -c "unlink /tmp/studyos.dump"
$tar = Join-Path $out "storage-$day.tar.gz"
# Windows' own tar (Git for Windows ships a GNU tar that misreads D:\ paths).
& "$env:SystemRoot\System32\tar.exe" -czf $tar -C $root storage
if ($LASTEXITCODE -ne 0) { throw "Packing the storage folder failed." }
Write-Host "Made:"
Get-Item $dump, $tar | Format-Table Name, @{ n = "MB"; e = { [math]::Round($_.Length / 1MB, 1) } }
