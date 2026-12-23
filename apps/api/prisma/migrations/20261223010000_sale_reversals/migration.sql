BEGIN;
-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "return_id" UUID;

-- CreateTable
CREATE TABLE "refund_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "days" INTEGER NOT NULL DEFAULT 7,

    CONSTRAINT "refund_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "draft_abandonments" (
    "sale_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "digest" TEXT NOT NULL,
    "actor_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "appointment_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "draft_abandonments_pkey" PRIMARY KEY ("sale_id")
);

-- CreateTable
CREATE TABLE "sale_reversals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" BIGSERIAL NOT NULL,
    "sale_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "digest" TEXT NOT NULL,
    "actor_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sale_reversals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reversal_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reversal_id" UUID NOT NULL,
    "line_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "disposition" TEXT NOT NULL,
    "item_discount" DECIMAL(14,2) NOT NULL,
    "bill_discount" DECIMAL(14,2) NOT NULL,
    "tax" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "reversal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reversal_payments" (
    "reversal_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reference" VARCHAR(40),

    CONSTRAINT "reversal_payments_pkey" PRIMARY KEY ("reversal_id","payment_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "draft_abandonments_request_id_key" ON "draft_abandonments"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_reversals_number_key" ON "sale_reversals"("number");

-- CreateIndex
CREATE UNIQUE INDEX "sale_reversals_request_id_key" ON "sale_reversals"("request_id");

-- CreateIndex
CREATE INDEX "sale_reversals_sale_id_number_idx" ON "sale_reversals"("sale_id", "number");

-- CreateIndex
CREATE INDEX "reversal_lines_line_id_idx" ON "reversal_lines"("line_id");

-- CreateIndex
CREATE UNIQUE INDEX "reversal_lines_reversal_id_line_id_key" ON "reversal_lines"("reversal_id", "line_id");

-- CreateIndex
CREATE INDEX "reversal_payments_payment_id_idx" ON "reversal_payments"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_return_id_key" ON "stock_movements"("return_id");

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "reversal_lines"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "draft_abandonments" ADD CONSTRAINT "draft_abandonments_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "draft_abandonments" ADD CONSTRAINT "draft_abandonments_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_reversals" ADD CONSTRAINT "sale_reversals_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_reversals" ADD CONSTRAINT "sale_reversals_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "reversal_lines" ADD CONSTRAINT "reversal_lines_reversal_id_fkey" FOREIGN KEY ("reversal_id") REFERENCES "sale_reversals"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "reversal_lines" ADD CONSTRAINT "reversal_lines_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "sale_lines"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "reversal_payments" ADD CONSTRAINT "reversal_payments_reversal_id_fkey" FOREIGN KEY ("reversal_id") REFERENCES "sale_reversals"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "reversal_payments" ADD CONSTRAINT "reversal_payments_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE refund_settings ADD CHECK(id=1 AND days BETWEEN 0 AND 365);
INSERT INTO refund_settings DEFAULT VALUES;
ALTER TABLE sale_reversals ADD CHECK(kind IN ('VOID','REFUND') AND total>=0 AND length(trim(reason)) BETWEEN 3 AND 250);
ALTER TABLE draft_abandonments ADD CHECK(length(trim(reason)) BETWEEN 3 AND 250);
ALTER TABLE reversal_lines ADD CHECK(quantity>0 AND least(amount,tax,item_discount,bill_discount)>=0 AND tax<=amount
 AND disposition IN ('RESTOCK','DAMAGED','NOT_RETURNED','SERVICE'));
ALTER TABLE reversal_payments ADD CHECK(amount>0);
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_origin_shape,
 ADD CHECK ((kind='RETURN')=(return_id IS NOT NULL)),
 ADD CONSTRAINT stock_movements_origin_shape CHECK (
 (kind='RECEIPT' AND goods_receipt_line_id IS NOT NULL AND sale_line_id IS NULL
 AND quantity_delta BETWEEN 0.001 AND 99999999999.999 AND value_delta IS NOT NULL AND value_delta BETWEEN 0 AND 99999999999999.999999)
 OR (kind='SALE' AND goods_receipt_line_id IS NULL AND sale_line_id IS NOT NULL
 AND quantity_delta BETWEEN -999.999 AND -0.001 AND value_delta IS NULL)
 OR (kind='RETURN' AND goods_receipt_line_id IS NULL AND sale_line_id IS NULL
 AND quantity_delta BETWEEN 0.001 AND 999.999 AND value_delta IS NULL));

CREATE FUNCTION check_restock_origin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT FROM reversal_lines r JOIN sale_lines l ON l.id=r.line_id
 JOIN sale_reversals s ON s.id=r.reversal_id
 WHERE r.id=NEW.return_id AND r.disposition='RESTOCK' AND r.quantity=NEW.quantity_delta
 AND l.stock_location_id=NEW.location_id AND l.product_id=NEW.product_id
 AND s.actor_id=NEW.actor_user_id AND s.created_at=NEW.occurred_at)
 THEN RAISE EXCEPTION 'Invalid return stock movement' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_restock BEFORE INSERT ON stock_movements FOR EACH ROW
 WHEN (NEW.kind='RETURN') EXECUTE FUNCTION check_restock_origin();

CREATE FUNCTION lock_correction_sale() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE state text;
BEGIN
 SELECT status::text INTO state FROM sales WHERE id=NEW.sale_id FOR UPDATE;
 IF state IS DISTINCT FROM (CASE WHEN TG_TABLE_NAME='draft_abandonments' THEN 'DRAFT' ELSE 'POSTED' END)
 THEN RAISE EXCEPTION 'Invalid correction target' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER lock_abandon BEFORE INSERT ON draft_abandonments FOR EACH ROW EXECUTE FUNCTION lock_correction_sale();
CREATE TRIGGER lock_reversal BEFORE INSERT ON sale_reversals FOR EACH ROW EXECUTE FUNCTION lock_correction_sale();

CREATE FUNCTION guard_abandoned_sale() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid;
BEGIN
 IF TG_TABLE_NAME='sales' THEN target:=OLD.id;
 ELSIF TG_OP='DELETE' THEN target:=OLD.sale_id;
 ELSE target:=NEW.sale_id; END IF;
 IF EXISTS (SELECT FROM draft_abandonments WHERE sale_id=target)
 THEN RAISE EXCEPTION 'Abandoned draft is closed' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER abandoned_sale BEFORE UPDATE ON sales FOR EACH ROW EXECUTE FUNCTION guard_abandoned_sale();
CREATE TRIGGER abandoned_lines BEFORE INSERT OR UPDATE OR DELETE ON sale_lines FOR EACH ROW EXECUTE FUNCTION guard_abandoned_sale();

CREATE FUNCTION check_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r sale_reversals%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='sale_reversals' THEN r:=NEW;
 ELSE SELECT * INTO r FROM sale_reversals WHERE id=NEW.reversal_id; END IF;
 IF r.total IS DISTINCT FROM (SELECT sum(amount) FROM reversal_lines WHERE reversal_id=r.id)
 OR r.total <> (SELECT coalesce(sum(amount),0) FROM reversal_payments WHERE reversal_id=r.id)
 OR EXISTS (SELECT FROM reversal_lines x JOIN sale_lines l ON l.id=x.line_id
   WHERE x.reversal_id=r.id AND (l.sale_id<>r.sale_id OR (l.service_id IS NOT NULL)<>(x.disposition='SERVICE')
    OR (r.kind='REFUND' AND l.service_id IS NOT NULL)
    OR (x.disposition='RESTOCK' AND NOT EXISTS(SELECT FROM stock_movements WHERE return_id=x.id))))
 OR EXISTS (SELECT FROM reversal_payments x JOIN payments p ON p.id=x.payment_id
   WHERE x.reversal_id=r.id AND (p.sale_id<>r.sale_id OR (p.method='CASH')<>(x.reference IS NULL)))
 OR EXISTS (SELECT FROM payments p WHERE p.sale_id=r.sale_id AND p.amount <
    (SELECT sum(amount) FROM reversal_payments WHERE payment_id=p.id))
 OR EXISTS (SELECT FROM sale_lines l JOIN sales s ON s.id=l.sale_id LEFT JOIN tax_policies t ON t.id=s.tax_policy_id
    LEFT JOIN reversal_lines x ON x.line_id=l.id WHERE l.sale_id=r.sale_id
    GROUP BY l.id,t.mode HAVING sum(x.quantity)>l.quantity OR sum(x.tax)>l.tax_amount
    OR sum(x.item_discount)>l.item_discount_amount OR sum(x.bill_discount)>l.allocated_bill_discount
    OR sum(x.amount)>l.net_amount+CASE WHEN t.mode='EXCLUSIVE' THEN l.tax_amount ELSE 0 END
    OR (r.kind='VOID' AND sum(x.quantity) IS DISTINCT FROM l.quantity))
 OR EXISTS (SELECT FROM sale_lines l JOIN sales s ON s.id=l.sale_id
   LEFT JOIN tax_policies t ON t.id=s.tax_policy_id JOIN reversal_lines x ON x.line_id=l.id
   WHERE l.sale_id=r.sale_id GROUP BY l.id,t.mode HAVING sum(x.quantity)=l.quantity AND (
     sum(x.tax)<>l.tax_amount OR sum(x.item_discount)<>l.item_discount_amount
     OR sum(x.bill_discount)<>l.allocated_bill_discount
     OR sum(x.amount)<>l.net_amount+CASE WHEN t.mode='EXCLUSIVE' THEN l.tax_amount ELSE 0 END))
 OR EXISTS (SELECT FROM sale_reversals other WHERE other.sale_id=r.sale_id AND other.id<>r.id AND 'VOID' IN (other.kind,r.kind))
 THEN RAISE EXCEPTION 'Reversal does not reconcile' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER reconcile_reversal AFTER INSERT ON sale_reversals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_reversal();
CREATE CONSTRAINT TRIGGER reconcile_return AFTER INSERT ON reversal_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_reversal();
CREATE CONSTRAINT TRIGGER reconcile_payment_return AFTER INSERT ON reversal_payments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_reversal();
CREATE TRIGGER immutable_reversal BEFORE UPDATE OR DELETE ON sale_reversals FOR EACH ROW EXECUTE FUNCTION reject_posted_sale_changes();
CREATE TRIGGER immutable_return BEFORE UPDATE OR DELETE ON reversal_lines FOR EACH ROW EXECUTE FUNCTION reject_posted_sale_changes();
CREATE TRIGGER immutable_payment_return BEFORE UPDATE OR DELETE ON reversal_payments FOR EACH ROW EXECUTE FUNCTION reject_posted_sale_changes();
CREATE TRIGGER immutable_abandon BEFORE UPDATE OR DELETE ON draft_abandonments FOR EACH ROW EXECUTE FUNCTION reject_posted_sale_changes();
COMMIT;
