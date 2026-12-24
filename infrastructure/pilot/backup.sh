#!/usr/bin/env bash
# Use libpq environment settings and a private PGPASSFILE. Never put passwords in argv.
set -euo pipefail
umask 077
: "${PGHOST:?}" "${PGDATABASE:?}" "${PGUSER:?}" "${BACKUP_RECIPIENT:?}" "${BACKUP_DIR:?}"
[[ $BACKUP_RECIPIENT =~ ^[a-fA-F0-9]{40}$ && $PGDATABASE =~ ^[A-Za-z0-9_-]+$ ]]
[[ $BACKUP_DIR == /* && -d $BACKUP_DIR ]]
# Fail closed if the offsite mount has disappeared.
if [[ ${BACKUP_LOCAL_DRILL:-0} != 1 ]]; then
  mountpoint -q "$BACKUP_DIR" || { echo 'Offsite backup volume missing' >&2; exit 1; }
fi
cd "$BACKUP_DIR"
name="${PGDATABASE}-$(date -u +%Y%m%dT%H%M%SZ)"
stage=$(mktemp -d .pending-XXXXXXXX)
trap 'rm -f -- "$stage/data.gpg" "$stage/SHA256SUMS"; rmdir "$stage" 2>/dev/null || true' EXIT
pg_dump --no-password --format=custom --no-owner --no-acl --exclude-table-data=public.sessions |
  gpg --batch --no-auto-key-locate --trust-model always --recipient "$BACKUP_RECIPIENT" --output "$stage/data.gpg" --encrypt
(cd "$stage" && sha256sum data.gpg >SHA256SUMS && sha256sum --check SHA256SUMS)
mv -T "$stage" "$name"
trap - EXIT
printf 'Published %s\n' "$name"
