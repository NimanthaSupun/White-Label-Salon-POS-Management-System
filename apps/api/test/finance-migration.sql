\ir commissions-migration.sql
\ir ../prisma/migrations/20261223040000_finance/migration.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM cash_movements) <> 1 OR NOT EXISTS
 (SELECT FROM cash_movements WHERE amount=1100.01 AND session_id IS NULL AND kind='SALE')
 OR EXISTS (SELECT FROM cash_sessions)
 THEN RAISE EXCEPTION 'Incorrect historical cash activity'; END IF;
END $$;
