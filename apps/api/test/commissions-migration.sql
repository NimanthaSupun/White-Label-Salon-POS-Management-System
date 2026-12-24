-- The included fixture guards the database name and requires an empty database.
\ir stock-valuation-migration.sql
\ir ../prisma/migrations/20261223030000_commissions/migration.sql

-- Refund part of a sale that predates commission tracking. Nothing is inferred.
BEGIN;
INSERT INTO sale_reversals(sale_id,request_id,digest,actor_id,kind,reason,total,created_at)
VALUES (:'paid',gen_random_uuid(),'test',:'actor','REFUND','Legacy return',600.01,now())
RETURNING id AS legacy_return \gset
INSERT INTO reversal_lines(reversal_id,line_id,quantity,disposition,item_discount,bill_discount,tax,amount)
VALUES (:'legacy_return',:'outgoing',0.5,'DAMAGED',0,0,0,600.01);
INSERT INTO reversal_payments(reversal_id,payment_id,amount)
SELECT :'legacy_return',id,600.01 FROM payments WHERE sale_id=:'paid' AND method='CASH';
SET CONSTRAINTS ALL IMMEDIATE;
DO $$
BEGIN
 IF EXISTS (SELECT FROM commission_entries) THEN
   RAISE EXCEPTION 'Unexpected commission on pre-module record';
 END IF;
END $$;
ROLLBACK;

-- Existing drafts use the rule in effect when posted. A fixed amount cannot
-- exceed the actual variable price, even for a free service.
BEGIN;
INSERT INTO commission_rules(id,digest,channel,target,label,method,rate,effective_at,actor_id)
VALUES (gen_random_uuid(),'fixture','SERVICE','DEFAULT','Test default','FIXED',100,now(),:'actor');
UPDATE sale_lines SET unit_price=25 WHERE sale_id=:'draft';
INSERT INTO sale_lines(sale_id,service_id,staff_id,quantity,name_snapshot,unit_snapshot,variable_price,unit_price,request_hash)
VALUES (:'draft',:'service',:'stylist',1,'Free','service',true,0,repeat('f',64));
SELECT pg_temp.post_sale(:'draft',25);
INSERT INTO payments(sale_id,method,amount,cash_tendered) VALUES (:'draft','CASH',25,25);
SET CONSTRAINTS ALL IMMEDIATE;
DO $$
BEGIN
 IF (SELECT count(*) FROM commission_entries)<>2
    OR NOT EXISTS (SELECT FROM commission_entries WHERE basis=25 AND amount=25)
    OR NOT EXISTS (SELECT FROM commission_entries WHERE basis=0 AND amount=0)
 THEN RAISE EXCEPTION 'Invalid variable or free service commission'; END IF;
END $$;
ROLLBACK;
