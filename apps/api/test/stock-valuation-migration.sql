-- Run only on a fresh disposable salon_checkout_discounts_test database.
-- The included migration test guards the database name and seeds a GRN and sale.
\ir checkout-discounts-migration.sql
\ir ../prisma/migrations/20261222000000_add_brand_images/migration.sql
\ir ../prisma/migrations/20261223000000_tax_policies/migration.sql
\ir ../prisma/migrations/20261223010000_sale_reversals/migration.sql
CREATE TEMP TABLE before_stock AS SELECT to_jsonb(m) AS original FROM stock_movements m;
\ir ../prisma/migrations/20261223020000_stock_valuation/migration.sql

DO $$
BEGIN
 IF NOT EXISTS (SELECT FROM stock_balances WHERE quantity=1.5 AND value IS NULL AND revision=2)
 OR NOT EXISTS (SELECT FROM movement_costs WHERE method='LEGACY' AND delta=1000)
 OR NOT EXISTS (SELECT FROM movement_costs WHERE method='LEGACY' AND delta IS NULL)
 OR EXISTS (SELECT original FROM before_stock EXCEPT SELECT to_jsonb(m)-'change_id' FROM stock_movements m)
 THEN RAISE EXCEPTION 'Legacy quantity, cost or ledger changed'; END IF;
END $$;

BEGIN;
SET LOCAL salon.development_valuation = 'on';
INSERT INTO stock_changes(id,digest,kind,product_id,location_id,actor_id,revision,expected,counted,unit,opening_value,evidence,reason)
 VALUES(gen_random_uuid(),'test','OPENING',:'product',:'location',:'actor',2,1.5,1.5,'litre',100,'Stock document','Verified opening value');
INSERT INTO stock_changes(id,digest,kind,product_id,location_id,actor_id,revision,expected,counted,unit,reason)
 VALUES(gen_random_uuid(),'test','LOSS',:'product',:'location',:'actor',3,1.5,1,'litre','Missing quantity');
INSERT INTO stock_changes(id,digest,kind,product_id,location_id,actor_id,revision,expected,counted,unit,reason)
 VALUES(gen_random_uuid(),'test','DAMAGE',:'product',:'location',:'actor',4,1,0,'litre','Damaged remainder');
DO $$
BEGIN
 IF NOT EXISTS (SELECT FROM movement_costs WHERE delta=-33.333333 AND balance_after=66.666667)
 OR NOT EXISTS (SELECT FROM movement_costs WHERE delta=-66.666667 AND balance_after=0)
 OR NOT EXISTS (SELECT FROM stock_balances WHERE quantity=0 AND value=0 AND revision=5)
 OR (SELECT sum(quantity_delta) FROM stock_movements)<>0
 OR NOT EXISTS (SELECT FROM movement_costs WHERE method='LEGACY' AND delta IS NULL)
 THEN RAISE EXCEPTION 'Cost rounding or historical provenance error'; END IF;
END $$;
ROLLBACK;
