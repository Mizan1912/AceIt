#!/bin/sh
# Runs inside the "backup" container: once at start, then every 24 hours.
# Writes /backups/studyos-YYYY-MM-DD.dump (pg_dump custom format) and
# /backups/storage-YYYY-MM-DD.tar.gz, and keeps the last KEEP_DAYS days.
set -eu
KEEP_DAYS="${KEEP_DAYS:-14}"
while true; do
  day="$(date +%F)"
  if pg_dump -h db -U studyos -d studyos -Fc -f "/backups/studyos-$day.dump.part"; then
    mv "/backups/studyos-$day.dump.part" "/backups/studyos-$day.dump"
    tar -czf "/backups/storage-$day.tar.gz" -C /data storage
    echo "backup ok: $day"
  else
    echo "backup FAILED: $day" >&2
  fi
  # Old backups only, by age, inside /backups.
  find /backups -maxdepth 1 -type f \( -name 'studyos-*.dump' -o -name 'storage-*.tar.gz' \) -mtime +"$KEEP_DAYS" -exec rm -f {} +
  sleep 86400
done
