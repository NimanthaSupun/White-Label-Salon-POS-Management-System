#!/usr/bin/env bash
# Run only with a trusted archive on a recovery host. No connection to a live database.
set -euo pipefail
cd "${1:?Supply an encrypted backup directory}"
[[ $(wc -l < SHA256SUMS) == 1 ]] && grep -Exq '[a-f0-9]{64}  data.gpg' SHA256SUMS || exit 1
sha256sum --check SHA256SUMS
started=$SECONDS
container=$(docker run --rm -d --network none -e POSTGRES_PASSWORD="$(openssl rand -hex 24)" -e POSTGRES_DB=drill postgres:17-alpine)
trap 'docker stop -t 2 "$container" >/dev/null' EXIT
for _ in {1..45}; do
  docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d drill >/dev/null && break
  sleep 1
done
# Use the same client tools as backup. All SQL runs in the disposable container.
query=(docker exec -i "$container" psql -Xq -U postgres -d drill -v ON_ERROR_STOP=1)
gpg --batch --decrypt data.gpg | pg_restore --no-owner --no-privileges --file=- | "${query[@]}" >/dev/null
"${query[@]}" <<'SQL'
DO $$ BEGIN
 IF EXISTS (SELECT FROM sessions) OR EXISTS (SELECT FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL)
 THEN RAISE EXCEPTION 'Unexpected sessions or unfinished migration'; END IF;
END $$;
SELECT (SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL) AS migrations,
       (SELECT count(*) FROM users) AS users,
       (SELECT count(*) FROM sales WHERE status='POSTED') AS sales,
       (SELECT count(*) FROM expenses) AS expenses,
       (SELECT count(*) FROM expense_attachments) AS attachments,
       (SELECT count(*) FROM audit_events) AS audit_events;
SQL
printf 'Restore verified in %ss\n' "$((SECONDS-started))"
