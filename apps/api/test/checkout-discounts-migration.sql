-- psql -X -d salon_checkout_discounts_test -f test/checkout-discounts-migration.sql
-- Use a fresh disposable database. The migrations commit their own transactions.
\set ON_ERROR_STOP on
DO $$
BEGIN
    IF current_database() <> 'salon_checkout_discounts_test'
       OR EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public') THEN
        RAISE EXCEPTION 'Expected a fresh disposable salon_checkout_discounts_test database';
    END IF;
END;
$$;

\ir ../prisma/migrations/20261209000000_init_salon_settings/migration.sql
\ir ../prisma/migrations/20261210000000_constrain_salon_settings/migration.sql
\ir ../prisma/migrations/20261210010000_init_identity_access/migration.sql
\ir ../prisma/migrations/20261210020000_add_staff_and_customers/migration.sql
\ir ../prisma/migrations/20261212000000_add_service_catalog/migration.sql
\ir ../prisma/migrations/20261212010000_add_staff_service_assignments/migration.sql
\ir ../prisma/migrations/20261212020000_add_staff_working_hours/migration.sql
\ir ../prisma/migrations/20261213000000_add_salon_opening_hours/migration.sql
\ir ../prisma/migrations/20261213010000_add_appointment_booking/migration.sql
\ir ../prisma/migrations/20261213020000_add_appointment_status_history/migration.sql
\ir ../prisma/migrations/20261213030000_add_appointment_rescheduling/migration.sql
\ir ../prisma/migrations/20261213040000_add_retail_catalog/migration.sql
\ir ../prisma/migrations/20261213050000_add_suppliers/migration.sql
\ir ../prisma/migrations/20261213060000_add_stock_receiving/migration.sql
\ir ../prisma/migrations/20261214000000_add_checkout_drafts/migration.sql
\ir ../prisma/migrations/20261214010000_add_sale_posting/migration.sql

-- Work against the actual pre-discount schema, including all posting triggers.
BEGIN;
INSERT INTO users (email, "passwordHash", role)
VALUES ('owner@example.test', 'test-fixture', 'OWNER') RETURNING id AS actor \gset
INSERT INTO staff (employee_code, display_name)
VALUES ('ST01', 'Test stylist') RETURNING id AS stylist \gset
INSERT INTO service_categories (name) VALUES ('Hair') RETURNING id AS category \gset
INSERT INTO services (category_id, code, name, duration_minutes, base_price)
VALUES (:'category', 'CUT', 'Current haircut', 30, 3000) RETURNING id AS service \gset
INSERT INTO appointments (created_by_user_id, request_id, request_hash, source, status)
VALUES (:'actor', gen_random_uuid(), repeat('a',64), 'WALK_IN', 'COMPLETED')
RETURNING id AS visit \gset
INSERT INTO appointment_services (appointment_id, service_id, staff_id, starts_at, ends_at,
                                  duration_minutes, service_name_snapshot, quoted_price)
VALUES (:'visit', :'service', :'stylist', now(), now() + interval '30 minutes', 30, 'Old haircut', 2500)
RETURNING id AS booked \gset

SELECT id AS location FROM stock_locations WHERE code = 'RETAIL' \gset
INSERT INTO suppliers (name) VALUES ('Sample supplier') RETURNING id AS supplier \gset
INSERT INTO products (sku, name, unit, selling_price)
VALUES ('SH01', 'Shampoo', 'litre', 1200.01) RETURNING id AS product \gset
INSERT INTO goods_receipts (supplier_id, received_on, created_by_user_id)
VALUES (:'supplier', current_date, :'actor') RETURNING id AS grn \gset
INSERT INTO goods_receipt_lines (receipt_id, line_number, product_id, location_id, quantity,
    unit_cost, selling_price_snapshot, product_name_snapshot, sku_snapshot, unit_snapshot)
VALUES (:'grn', 1, :'product', :'location', 2, 500, 1200.01, 'Shampoo', 'SH01', 'litre')
RETURNING id AS incoming \gset
UPDATE goods_receipts SET status = 'POSTED', receipt_number = 1, supplier_name_snapshot = 'Sample supplier',
    total_cost = 1000, posted_by_user_id = :'actor', posted_at = now(), posting_revision = updated_at
WHERE id = :'grn';
INSERT INTO stock_movements (product_id, location_id, quantity_delta, value_delta,
                             goods_receipt_line_id, actor_user_id, occurred_at)
VALUES (:'product', :'location', 2, 1000, :'incoming', :'actor', now());

CREATE FUNCTION pg_temp.post_sale(target uuid, payable numeric) RETURNS void LANGUAGE sql AS $$
    UPDATE sales SET status = 'POSTED', receipt_number = nextval('sale_receipt_number_seq'),
        total = payable, posted_at = now(), posted_by_user_id = cashier_user_id,
        post_request_id = gen_random_uuid(), post_request_hash = repeat('b', 64)
    WHERE id = target;
$$;

INSERT INTO sales (cashier_user_id, appointment_id) VALUES (:'actor', :'visit') RETURNING id AS paid \gset
INSERT INTO sale_lines (sale_id, service_id, appointment_service_id, staff_id,
                        quantity, name_snapshot, unit_snapshot, unit_price)
VALUES (:'paid', :'service', :'booked', :'stylist', 1, 'Old haircut', 'service', 2500);
INSERT INTO sale_lines (sale_id, product_id, stock_location_id, quantity, name_snapshot,
                        unit_snapshot, unit_price, request_hash)
VALUES (:'paid', :'product', :'location', 0.5, 'Shampoo', 'litre', 1200.01, repeat('c',64))
RETURNING id AS outgoing \gset
SELECT pg_temp.post_sale(:'paid', 3100.01);
INSERT INTO payments (sale_id, method, amount, cash_tendered, reference)
VALUES (:'paid', 'CASH', 1100.01, 1200, NULL), (:'paid', 'CARD', 2000, NULL, 'TEST-123');
INSERT INTO stock_movements (product_id, location_id, kind, quantity_delta, sale_line_id, actor_user_id, occurred_at)
VALUES (:'product', :'location', 'SALE', -0.5, :'outgoing', :'actor', now());

INSERT INTO sales (cashier_user_id) VALUES (:'actor') RETURNING id AS free \gset
INSERT INTO sales (cashier_user_id) VALUES (:'actor') RETURNING id AS draft \gset
INSERT INTO sale_lines (sale_id, service_id, staff_id, quantity, name_snapshot,
                        unit_snapshot, variable_price, unit_price, request_hash)
VALUES (:'free', :'service', :'stylist', 1, 'Free', 'service', true, 0, repeat('d',64)),
       (:'draft', :'service', :'stylist', 1, 'Unpriced', 'service', true, NULL, repeat('e',64));
SELECT pg_temp.post_sale(:'free', 0);
COMMIT;

-- A view keeps its original column list even when the base tables are extended.
CREATE TEMP VIEW original_columns AS
    SELECT to_jsonb(s) AS data FROM (SELECT * FROM sales) s
    UNION ALL SELECT to_jsonb(l) FROM (SELECT * FROM sale_lines) l
    UNION ALL SELECT to_jsonb(p) FROM payments p
    UNION ALL SELECT to_jsonb(m) FROM stock_movements m;
CREATE TEMP TABLE legacy AS SELECT * FROM original_columns;

\ir ../prisma/migrations/20261219000000_add_checkout_discounts/migration.sql

BEGIN;
DO $$
BEGIN
    IF EXISTS ((TABLE legacy EXCEPT ALL TABLE original_columns)
               UNION ALL (TABLE original_columns EXCEPT ALL TABLE legacy)) THEN
        RAISE EXCEPTION 'Migration changed existing records';
    END IF;
    IF EXISTS (SELECT FROM sales WHERE gross_subtotal IS DISTINCT FROM total OR total_discount <> 0)
       OR EXISTS (SELECT FROM sale_lines WHERE gross_amount IS DISTINCT FROM round(quantity * unit_price, 2)
                  OR net_amount IS DISTINCT FROM gross_amount) THEN
        RAISE EXCEPTION 'Legacy totals, half-cent rounding or unpriced draft changed';
    END IF;
END;
$$;

-- Run each invalid operation in its own subtransaction. Force deferred posting
-- checks to fire here, and verify the failure came from the expected guard.
CREATE FUNCTION pg_temp.reject(command text, expected text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE constraint_id text;
BEGIN
    EXECUTE command;
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'Expected rejection by % for %', expected, command;
EXCEPTION WHEN check_violation OR foreign_key_violation OR generated_always THEN
    GET STACKED DIAGNOSTICS constraint_id = CONSTRAINT_NAME;
    IF expected NOT IN (SQLSTATE, SQLERRM, constraint_id) THEN RAISE; END IF;
END;
$$;

SELECT pg_temp.reject('UPDATE sales SET total = 1 WHERE status = ''POSTED''', 'Posted sales are immutable');
SELECT pg_temp.reject('UPDATE sale_lines SET item_discount_amount = 1 WHERE unit_price = 2500',
                      'Only draft sale lines can change');
SELECT pg_temp.reject('UPDATE sale_lines SET net_amount = 0 WHERE unit_price IS NULL', '428C9');
SELECT pg_temp.reject('UPDATE sales SET gross_subtotal = 1 WHERE status = ''DRAFT''', '428C9');
SELECT pg_temp.reject('UPDATE sale_lines SET allocated_bill_discount = 1 WHERE unit_price IS NULL',
                      'sale_lines_discount_amounts');
SELECT pg_temp.reject('UPDATE sales SET bill_discount_value = 1 WHERE status = ''DRAFT''',
                      'sales_bill_discount_details');

-- Stacked discounts, including a fixed reduction on an extended line.
UPDATE sale_lines SET unit_price = 2500, item_discount_kind = 'PERCENTAGE', item_discount_value = 10,
    item_discount_reason = 'Seasonal offer', item_discount_by_user_id = :'actor', item_discount_at = now(),
    item_discount_amount = 250, allocated_bill_discount = 112.50 WHERE sale_id = :'draft';
INSERT INTO sale_lines (sale_id, service_id, staff_id, quantity, name_snapshot, unit_snapshot, unit_price,
    request_hash, item_discount_kind, item_discount_value, item_discount_reason, item_discount_by_user_id,
    item_discount_at, item_discount_amount, allocated_bill_discount)
VALUES (:'draft', :'service', :'stylist', 2, 'Additional service', 'service', 600, repeat('f',64),
        'FIXED_AMOUNT', 100, 'Seasonal offer', :'actor', now(), 100, 55);
UPDATE sales SET item_discount_total = 350, bill_discount_kind = 'PERCENTAGE', bill_discount_value = 5,
    bill_discount_reason = 'Bill offer', bill_discount_by_user_id = :'actor', bill_discount_at = now(),
    bill_discount_amount = 167.50 WHERE id = :'draft';

SELECT pg_temp.reject('UPDATE sale_lines SET item_discount_at = NULL WHERE item_discount_kind IS NOT NULL',
                      'sale_lines_item_discount_details');
SELECT pg_temp.reject('UPDATE sale_lines SET item_discount_reason = ''  '' WHERE item_discount_kind IS NOT NULL',
                      'sale_lines_item_discount_details');
SELECT pg_temp.reject('UPDATE sale_lines SET allocated_bill_discount = 1200 WHERE item_discount_kind = ''FIXED_AMOUNT''',
                      'sale_lines_discount_amounts');
SELECT pg_temp.reject('UPDATE sale_lines SET item_discount_value = 9 WHERE item_discount_kind = ''PERCENTAGE''',
                      'sale_lines_item_discount_details');
SELECT pg_temp.reject('UPDATE sale_lines SET item_discount_value = 50 WHERE item_discount_kind = ''FIXED_AMOUNT''',
                      'sale_lines_item_discount_details');
SELECT pg_temp.reject('UPDATE sale_lines SET allocated_bill_discount = -1 WHERE item_discount_kind IS NOT NULL',
                      'sale_lines_discount_amounts');
SELECT pg_temp.reject('UPDATE sales SET bill_discount_value = 101 WHERE status = ''DRAFT''',
                      'sales_bill_discount_details');
SELECT pg_temp.reject('UPDATE sales SET bill_discount_by_user_id = gen_random_uuid() WHERE status = ''DRAFT''',
                      'sales_bill_discount_by_user_id_fkey');

CREATE FUNCTION pg_temp.try_post(amount_paid numeric) RETURNS void LANGUAGE plpgsql AS $$
DECLARE draft uuid;
BEGIN
    SELECT id INTO STRICT draft FROM sales WHERE status = 'DRAFT';
    PERFORM pg_temp.post_sale(draft, 3182.50);
    INSERT INTO payments (sale_id, method, amount, cash_tendered, reference)
    VALUES (draft, 'CASH', amount_paid - 2000, 1200, NULL), (draft, 'CARD', 2000, NULL, 'TEST-456');
END;
$$;
SELECT pg_temp.reject('SELECT pg_temp.try_post(3182.49)', '23514');
SELECT pg_temp.reject('UPDATE sales SET bill_discount_value = 6 WHERE status = ''DRAFT'';
                       SELECT pg_temp.try_post(3182.50)', 'sales_bill_discount_details');
SELECT pg_temp.reject('UPDATE sale_lines SET allocated_bill_discount = 54.99 WHERE item_discount_kind = ''FIXED_AMOUNT'';
                       SELECT pg_temp.try_post(3182.50)',
                      'Posted sale must reconcile with its lines, discounts, payments, and stock movements');
SELECT pg_temp.reject('UPDATE sales SET item_discount_total = 351 WHERE status = ''DRAFT'';
                       SELECT pg_temp.try_post(3182.50)',
                      'Posted sale must reconcile with its lines, discounts, payments, and stock movements');
-- Gross, net and payments still balance, but the item/bill split is wrong.
SELECT pg_temp.reject('UPDATE sales SET item_discount_total = 351, bill_discount_kind = ''FIXED_AMOUNT'',
                           bill_discount_value = 166.50, bill_discount_amount = 166.50 WHERE status = ''DRAFT'';
                       SELECT pg_temp.try_post(3182.50)',
                      'Posted sale must reconcile with its lines, discounts, payments, and stock movements');
-- Even an otherwise balanced retail sale must include its stock movement.
SELECT pg_temp.reject('UPDATE sale_lines SET service_id = NULL, product_id = (SELECT id FROM products),
                           stock_location_id = (SELECT id FROM stock_locations WHERE code = ''RETAIL'')
                       WHERE item_discount_kind = ''FIXED_AMOUNT'';
                       SELECT pg_temp.try_post(3182.50)',
                      'Posted sale must reconcile with its lines, discounts, payments, and stock movements');
SELECT pg_temp.reject('UPDATE sales SET bill_discount_kind = ''FIXED_AMOUNT'', bill_discount_value = bill_discount_amount WHERE status = ''DRAFT'';
                       SELECT pg_temp.post_sale(id, 0) FROM sales WHERE status = ''DRAFT''',
                      'sales_discount_amounts');

SELECT pg_temp.try_post(3182.50);
SET CONSTRAINTS ALL IMMEDIATE;
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM sales WHERE total = 3182.50 AND gross_subtotal = 3700
                   AND total_discount = 517.50 AND status = 'POSTED')
       OR NOT EXISTS (SELECT FROM sale_lines WHERE net_amount = 2137.50 AND gross_amount = 2500)
       OR NOT EXISTS (SELECT FROM sale_lines WHERE net_amount = 1045 AND gross_amount = 1200) THEN
        RAISE EXCEPTION 'Incorrect discounted snapshots';
    END IF;
END;
$$;
SELECT pg_temp.reject('UPDATE sales SET bill_discount_reason = ''Changed'' WHERE total_discount > 0',
                      'Posted sales are immutable');
SELECT pg_temp.reject('UPDATE sale_lines SET allocated_bill_discount = 0 WHERE allocated_bill_discount > 0',
                      'Only draft sale lines can change');
ROLLBACK;
