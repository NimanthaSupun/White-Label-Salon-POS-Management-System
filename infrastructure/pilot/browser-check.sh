#!/usr/bin/env bash
# Local browser acceptance test. Never point this at an existing database.
set -euo pipefail
cd "$(dirname "$0")/../../apps/api"
unset PGSERVICE PGHOSTADDR
export PGHOST=127.0.0.1 PGUSER=postgres PGDATABASE=salon_browser_test
PGPASSWORD=$(openssl rand -hex 24)
export PGPASSWORD
container=$(docker run --rm -d -p 127.0.0.1::5432 -e POSTGRES_PASSWORD="$PGPASSWORD" -e POSTGRES_DB="$PGDATABASE" postgres:17-alpine)
cleanup(){
  if [[ -n ${api:-} ]]; then kill "$api" 2>/dev/null || true; fi
  if [[ -n ${web:-} ]]; then kill "$web" 2>/dev/null || true; fi
  docker stop -t 2 "$container" >/dev/null
}
trap cleanup EXIT
PGPORT=$(docker port "$container" 5432/tcp | cut -d: -f2)
export PGPORT
for _ in {1..45}; do pg_isready >/dev/null && break; sleep 1; done
export DATABASE_URL="postgresql://postgres:$PGPASSWORD@127.0.0.1:$PGPORT/$PGDATABASE"
pnpm exec prisma migrate deploy >/dev/null
fixture=$(openssl rand -hex 20)
hash=$(printf '%s' "$fixture" | node -e 'require("./dist/src/auth/credentials").hashPassword(require("fs").readFileSync(0,"utf8")).then(console.log)')
psql -X -v ON_ERROR_STOP=1 -v hash="$hash" <<'SQL'
INSERT INTO users (email,"passwordHash",role) VALUES ('owner@example.test',:'hash','OWNER'),('stylist@example.test',:'hash','STYLIST'),('receptionist@example.test',:'hash','RECEPTIONIST'),('manager@example.test',:'hash','MANAGER');
INSERT INTO staff (employee_code,display_name,can_take_bookings,user_id) SELECT 'QA','QA Anu',true,id FROM users WHERE role='STYLIST';
INSERT INTO staff (employee_code,display_name,can_take_bookings) VALUES ('QB','QA Bea',true);
INSERT INTO service_categories(name) VALUES ('QA Hair');
INSERT INTO services(category_id,code,name,duration_minutes,base_price) SELECT id,'QA','QA Cut',30,2500 FROM service_categories;
INSERT INTO staff_services(staff_id,service_id) SELECT staff.id,services.id FROM staff,services;
INSERT INTO business_hours(weekday,opens_minute,closes_minute) SELECT n,480,1080 FROM generate_series(1,7) n ON CONFLICT(weekday) DO UPDATE SET opens_minute=480,closes_minute=1080;
INSERT INTO staff_schedules(staff_id,weekday,start_minute,end_minute,effective_from) SELECT id,n,480,1080,'2026-01-01' FROM staff,generate_series(1,7) n;
INSERT INTO products(name,sku,unit,selling_price) VALUES ('QA Shampoo','QA01','bottle',1000);
INSERT INTO suppliers(name) VALUES ('QA Supplies');
SQL
ids=$(psql -XAt -c 'select staff.id,services.id,suppliers.id,products.id from staff,services,suppliers,products where staff.user_id is not null')
read -r api_port web_port < <(python3 - <<'PY'
import socket
with socket.socket() as a, socket.socket() as b:
    for s in (a, b):
        s.bind(("127.0.0.1", 0))
    print(a.getsockname()[1], b.getsockname()[1])
PY
)
origin="http://127.0.0.1:$web_port"
base="http://127.0.0.1:$api_port/api/v1"
NODE_ENV=test APP_ORIGIN="$origin" API_PORT="$api_port" REDIS_URL='' CHECKOUT_DISCOUNTS=true node dist/src/main.js >/dev/null & api=$!
cd ../web
API_BASE_URL="$base" node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$web_port" >/dev/null & web=$!
for _ in {1..45}; do
  kill -0 "$web" "$api"
  if curl -fs "$base/health/database" >/dev/null && curl -fs "$origin/login" >/dev/null; then
    printf '%s' "$fixture" | python3 ../../infrastructure/pilot/browser-check.py "$origin" "$base" "$ids"
    psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
 IF (SELECT count(DISTINCT action) FROM audit_events WHERE action IN
   ('customer.care.read','customer.care.profile','customer.care.treatment','customer.care.withdraw')) <> 4
 OR EXISTS (SELECT FROM audit_events WHERE action LIKE 'customer.care.%'
   AND (changes IS NOT NULL OR reason IS NOT NULL OR "actorUserId" IS NULL OR "targetId" IS NULL))
 OR EXISTS (SELECT FROM customer_care) OR EXISTS (SELECT FROM treatment_records)
 THEN RAISE EXCEPTION 'Private care audit or removal check failed'; END IF;
END $$;
SQL
    echo "Private care audit and removal verified"
    exit
  fi
  sleep 1
done
echo 'Test services did not start' >&2
exit 1
