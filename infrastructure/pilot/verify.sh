#!/usr/bin/env bash
# Synthetic data, isolated local PostgreSQL, and an ephemeral recovery key.
set -euo pipefail
cd "$(dirname "$0")/../../apps/api"
pilot="$PWD/../../infrastructure/pilot"
umask 077
tmp=$(mktemp -d)
export GNUPGHOME="$tmp/key" BACKUP_DIR="$tmp/archives" BACKUP_LOCAL_DRILL=1
mkdir "$GNUPGHOME" "$BACKUP_DIR"
export PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD="$(openssl rand -hex 24)"
container=$(docker run --rm -d -p 127.0.0.1::5432 -e POSTGRES_PASSWORD="$PGPASSWORD" postgres:17-alpine)
cleanup(){
 docker stop -t 2 "$container" >/dev/null
 gpgconf --kill all || true
 rm -rf -- "$tmp"
}
trap cleanup EXIT
PGPORT=$(docker port "$container" 5432/tcp | cut -d: -f2)
export PGPORT
unset PGSERVICE PGDATABASE
for _ in {1..45}; do pg_isready -d postgres >/dev/null && break; sleep 1; done
for suite in discounts finance; do
 export PGDATABASE="salon_${suite}_test"
 createdb "$PGDATABASE"
 export DATABASE_URL="postgresql://postgres:$PGPASSWORD@127.0.0.1:$PGPORT/$PGDATABASE"
 pnpm exec prisma migrate deploy >/dev/null
 pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
 key=${suite%s}
 env "${key^^}_TEST_DATABASE_URL=$DATABASE_URL" NODE_OPTIONS=--experimental-vm-modules pnpm exec jest --config "test/jest-$suite.json" --runInBand
done
python3 "$pilot/instances.py"
createdb salon_checkout_discounts_test
psql -Xq -v ON_ERROR_STOP=1 -d salon_checkout_discounts_test -f test/finance-migration.sql -f prisma/migrations/20261223050000_reporting/migration.sql -f prisma/migrations/20261224010000_supplier_payables/migration.sql -f prisma/migrations/20261224020000_internal_stock/migration.sql -f prisma/migrations/20261227010000_batches/migration.sql -f prisma/migrations/20261227020000_recipes/migration.sql -f prisma/migrations/20261228010000_internal_counts/migration.sql -f prisma/migrations/20261228020000_supplier_returns/migration.sql -f prisma/migrations/20261228030000_payment_corrections/migration.sql -f prisma/migrations/20261228040000_split_payments/migration.sql >/dev/null
psql -Xq -v ON_ERROR_STOP=1 -d salon_checkout_discounts_test <<'SQL'
DO $$ BEGIN
 IF EXISTS (
  SELECT FROM stock_balances s FULL JOIN lot_balances b USING(product_id,location_id)
  WHERE coalesce(s.quantity,0)<>coalesce(b.quantity,0) OR b.expires_on IS NOT NULL OR b.lot_number IS NOT NULL
 ) THEN RAISE EXCEPTION 'Batch migration changed historical balances'; END IF;
END $$;
SQL
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO sessions ("userId","tokenHash","expiresAt") SELECT id,sha256(id::text::bytea),now()+interval '1 hour' FROM users;
SQL
gpg --batch --pinentry-mode loopback --passphrase '' --quick-gen-key 'Drill <drill@example.test>' rsa2048 encrypt 1d
BACKUP_RECIPIENT=$(gpg --with-colons --list-keys | awk -F: '$1=="fpr"{print $10;exit}')
export BACKUP_RECIPIENT
"$pilot/backup.sh"
archive=("$BACKUP_DIR"/salon_finance_test-*)
"$pilot/restore-drill.sh" "${archive[0]}"
printf x >>"${archive[0]}/data.gpg"
if "$pilot/restore-drill.sh" "${archive[0]}" >/dev/null 2>&1; then echo 'Corrupted archive accepted' >&2;exit 1;fi
echo 'Corruption rejection verified'
