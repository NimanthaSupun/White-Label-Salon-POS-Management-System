BEGIN;
-- CreateTable
CREATE TABLE "supplier_invoices" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "issued_on" DATE NOT NULL,
    "due_on" DATE NOT NULL,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_settlements" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "method" "payment_method",
    "reference" VARCHAR(80) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "applied_on" DATE NOT NULL,
    "actor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "supplier_invoices_receipt_id_key" ON "supplier_invoices"("receipt_id");

-- CreateIndex
CREATE INDEX "supplier_invoices_supplier_id_due_on_idx" ON "supplier_invoices"("supplier_id", "due_on");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_invoices_supplier_id_reference_key" ON "supplier_invoices"("supplier_id", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_invoices_id_supplier_id_key" ON "supplier_invoices"("id", "supplier_id");

-- CreateIndex
CREATE INDEX "supplier_settlements_invoice_id_applied_on_idx" ON "supplier_settlements"("invoice_id", "applied_on");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_settlements_supplier_id_kind_reference_key" ON "supplier_settlements"("supplier_id", "kind", "reference");

-- AddForeignKey
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "goods_receipts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "supplier_settlements" ADD CONSTRAINT "supplier_settlements_invoice_id_supplier_id_fkey" FOREIGN KEY ("invoice_id", "supplier_id") REFERENCES "supplier_invoices"("id", "supplier_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "supplier_settlements" ADD CONSTRAINT "supplier_settlements_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE supplier_invoices ADD CHECK (amount>0 AND due_on>=issued_on
 AND reference=upper(trim(reference)) AND length(reference)>0);
ALTER TABLE supplier_settlements ADD CHECK (amount>0
 AND reference=upper(trim(reference)) AND length(reference)>0
 AND ((kind='PAYMENT' AND method IS NOT NULL) OR (kind='CREDIT' AND method IS NULL)));

CREATE FUNCTION check_supplier_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT FROM goods_receipts WHERE id=NEW.receipt_id
   AND supplier_id=NEW.supplier_id AND status='POSTED' AND total_cost=NEW.amount)
 THEN RAISE EXCEPTION 'Invoice must match posted receipt' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION check_supplier_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bill supplier_invoices%ROWTYPE;
BEGIN
 SELECT * INTO STRICT bill FROM supplier_invoices WHERE id=NEW.invoice_id FOR UPDATE;
 IF NEW.applied_on<bill.issued_on OR NEW.amount+
    (SELECT coalesce(sum(amount),0) FROM supplier_settlements WHERE invoice_id=bill.id)>bill.amount
 THEN RAISE EXCEPTION 'Invalid supplier allocation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_supplier_invoice BEFORE INSERT ON supplier_invoices
 FOR EACH ROW EXECUTE FUNCTION check_supplier_invoice();
CREATE TRIGGER validate_supplier_settlement BEFORE INSERT ON supplier_settlements
 FOR EACH ROW EXECUTE FUNCTION check_supplier_settlement();
CREATE TRIGGER immutable_supplier_invoice BEFORE UPDATE OR DELETE ON supplier_invoices
 FOR EACH ROW EXECUTE FUNCTION immutable_finance();
CREATE TRIGGER immutable_supplier_settlement BEFORE UPDATE OR DELETE ON supplier_settlements
 FOR EACH ROW EXECUTE FUNCTION immutable_finance();
COMMIT;
