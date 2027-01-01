BEGIN;
-- DropIndex
DROP INDEX "supplier_settlements_supplier_id_kind_reference_key";

-- CreateTable
CREATE TABLE "supplier_payment_corrections" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "reason" VARCHAR(250) NOT NULL,
    "replaced" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_payment_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payment_corrections_payment_id_key" ON "supplier_payment_corrections"("payment_id");

-- CreateIndex
CREATE INDEX "supplier_settlements_supplier_id_kind_reference_idx" ON "supplier_settlements"("supplier_id", "kind", "reference");

-- AddForeignKey
ALTER TABLE "supplier_payment_corrections" ADD CONSTRAINT "supplier_payment_corrections_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "supplier_settlements"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "supplier_payment_corrections" ADD CONSTRAINT "supplier_payment_corrections_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE supplier_payment_corrections ADD CHECK(length(trim(reason))>=3);
CREATE TRIGGER immutable_payment_correction BEFORE UPDATE OR DELETE ON supplier_payment_corrections
 FOR EACH ROW EXECUTE FUNCTION preserve_stock_record();

CREATE FUNCTION validate_payment_correction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM supplier_invoices i JOIN supplier_settlements s ON i.id=s.invoice_id
 WHERE s.id=NEW.payment_id AND s.kind='PAYMENT' FOR UPDATE OF i;
 IF NOT FOUND OR NOT EXISTS(SELECT FROM users WHERE id=NEW.actor_id AND role='OWNER')
 THEN RAISE EXCEPTION 'Invalid payment correction' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_payment_correction BEFORE INSERT ON supplier_payment_corrections
 FOR EACH ROW EXECUTE FUNCTION validate_payment_correction();

-- A replacement shares its correction request UUID. Check both rows at commit.
CREATE FUNCTION verify_replacement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.replaced AND NOT EXISTS(
 SELECT FROM supplier_settlements old_payment JOIN supplier_settlements replacement
 ON replacement.invoice_id=old_payment.invoice_id
 WHERE old_payment.id=NEW.payment_id AND replacement.id=NEW.id AND replacement.kind='PAYMENT'
 AND replacement.actor_id=NEW.actor_id AND replacement.id<>old_payment.id)
 THEN RAISE EXCEPTION 'Missing replacement payment' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER verify_replacement AFTER INSERT ON supplier_payment_corrections
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_replacement();

CREATE OR REPLACE FUNCTION check_supplier_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bill supplier_invoices%ROWTYPE;
BEGIN
 PERFORM 1 FROM suppliers WHERE id=NEW.supplier_id FOR UPDATE;
 SELECT * INTO STRICT bill FROM supplier_invoices WHERE id=NEW.invoice_id FOR UPDATE;
 IF EXISTS(SELECT FROM supplier_settlements s WHERE s.supplier_id=NEW.supplier_id
 AND s.kind=NEW.kind AND s.reference=NEW.reference AND NOT EXISTS(
 SELECT FROM supplier_payment_corrections c WHERE c.payment_id=s.id))
 THEN RAISE EXCEPTION 'Duplicate active reference' USING ERRCODE='23505'; END IF;
 IF NEW.applied_on<bill.issued_on OR NEW.amount+
 (SELECT coalesce(sum(s.amount),0) FROM supplier_settlements s WHERE s.invoice_id=bill.id
 AND NOT EXISTS(SELECT FROM supplier_payment_corrections c WHERE c.payment_id=s.id))>bill.amount
 THEN RAISE EXCEPTION 'Invalid supplier allocation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
COMMIT;
