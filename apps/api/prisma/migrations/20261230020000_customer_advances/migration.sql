-- AlterEnum
ALTER TYPE "payment_method" ADD VALUE 'ADVANCE';

-- CreateTable
CREATE TABLE "customer_advances" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "payment_method" NOT NULL,
    "reference" VARCHAR(40),
    "reason" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_advances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_advances_customer_id_created_at_idx" ON "customer_advances"("customer_id", "created_at");

-- AddForeignKey
ALTER TABLE "customer_advances" ADD CONSTRAINT "customer_advances_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "customer_advances" ADD CONSTRAINT "customer_advances_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE customer_advances ADD CHECK (
  kind IN ('RECEIVE','PAYOUT') AND amount BETWEEN 0.01 AND 999999999999.99
  AND length(trim(reason)) >= 3 AND method::text IN ('CASH','CARD','BANK_TRANSFER')
  AND (method='CASH')=(reference IS NULL)
);
CREATE TRIGGER immutable_advance BEFORE UPDATE OR DELETE ON customer_advances
 FOR EACH ROW EXECUTE FUNCTION immutable_finance();

CREATE VIEW customer_credit_entries AS
 SELECT customer_id,id,created_at AS at,kind::text AS kind,method::text AS method,
 CASE WHEN kind='RECEIVE' THEN amount ELSE -amount END AS delta,
 reference,reason,NULL::uuid AS sale_id FROM customer_advances
 UNION ALL
 SELECT s.customer_id,p.id,s.posted_at,'APPLIED','ADVANCE',-p.amount,NULL,NULL,s.id
 FROM payments p JOIN sales s ON s.id=p.sale_id WHERE p.method::text='ADVANCE'
 UNION ALL
 SELECT s.customer_id,r.id,r.created_at,'RESTORED','ADVANCE',rp.amount,NULL,NULL,s.id
 FROM reversal_payments rp JOIN payments p ON p.id=rp.payment_id
 JOIN sale_reversals r ON r.id=rp.reversal_id JOIN sales s ON s.id=p.sale_id
 WHERE p.method::text='ADVANCE';

ALTER TABLE cash_movements DROP CONSTRAINT cash_movements_check;
ALTER TABLE cash_movements ADD CONSTRAINT cash_movements_check CHECK(
 (kind IN ('SALE','EXPENSE_REVERSAL','ADDITION','ADJUST_UP','ADVANCE_IN') AND amount>0
 OR kind IN ('REFUND','VOID','EXPENSE','DEPOSIT','WITHDRAWAL','ADJUST_DOWN','ADVANCE_OUT') AND amount<0)
 AND (kind IN ('SALE','EXPENSE_REVERSAL','REFUND','VOID','EXPENSE','ADVANCE_IN','ADVANCE_OUT')
 OR (session_id IS NOT NULL AND reason IS NOT NULL AND length(trim(reason)) BETWEEN 3 AND 250)));

CREATE FUNCTION record_advance_cash() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 LOCK TABLE cash_sessions IN SHARE ROW EXCLUSIVE MODE;
 INSERT INTO cash_movements(session_id,kind,source_id,amount,actor_id,occurred_at,business_date)
 VALUES((SELECT id FROM cash_sessions WHERE closed_at IS NULL),
 CASE WHEN NEW.kind='RECEIVE' THEN 'ADVANCE_IN' ELSE 'ADVANCE_OUT' END,NEW.id,
 CASE WHEN NEW.kind='RECEIVE' THEN NEW.amount ELSE -NEW.amount END,
 NEW.actor_id,NEW.created_at,(NEW.created_at AT TIME ZONE 'Asia/Colombo')::date);
 RETURN NEW;
END $$;
CREATE TRIGGER advance_cash AFTER INSERT ON customer_advances
 FOR EACH ROW WHEN (NEW.method='CASH') EXECUTE FUNCTION record_advance_cash();
