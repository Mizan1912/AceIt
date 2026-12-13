#!/bin/sh
# Restore StudyOS data on the server from files made on your PC by
# scripts/export-for-server.ps1 (or from a nightly backup).
#   sh deploy/restore.sh studyos-2026-12-13.dump storage-2026-12-13.tar.gz
# It REPLACES the server's data with the files' data, so run it once, right
# after the first start and before you set your password.
set -eu
DUMP="$1"
STORE="${2:-}"
ENV_FILE="${STUDYOS_ENV_FILE:-deploy/.env}"
C() { docker compose -f deploy/docker-compose.prod.yml --env-file "$ENV_FILE" "$@"; }
[ -f "$DUMP" ] || { echo "No such file: $DUMP"; exit 1; }
echo "Stopping the API while the data is replaced..."
C stop api
# Warnings about objects that do not exist yet are normal on a fresh server.
C exec -T db pg_restore -U studyos -d studyos --clean --if-exists --no-owner < "$DUMP" || true
if [ -n "$STORE" ]; then
  [ -f "$STORE" ] || { echo "No such file: $STORE"; exit 1; }
  C run --rm -T --no-deps --entrypoint sh api -c "tar -xzf - -C /data" < "$STORE"
fi
C start api
echo "Done. Open your StudyOS address; it will ask for the setup code and a new password."
