BEGIN;
-- AlterTable
ALTER TABLE "supplier_settlements" ADD COLUMN     "group_id" UUID;

-- CreateTable
CREATE TABLE "supplier_payment_groups" (
    "id" UUID NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "supplier_payment_groups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "supplier_settlements_group_id_invoice_id_key" ON "supplier_settlements"("group_id", "invoice_id");

-- AddForeignKey
ALTER TABLE "supplier_settlements" ADD CONSTRAINT "supplier_settlements_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "supplier_payment_groups"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE supplier_payment_groups ADD CHECK(total>0);
ALTER TABLE supplier_settlements ADD CHECK(group_id IS NULL OR kind='PAYMENT');
CREATE TRIGGER immutable_payment_group BEFORE UPDATE OR DELETE ON supplier_payment_groups
 FOR EACH ROW EXECUTE FUNCTION preserve_stock_record();

CREATE FUNCTION verify_payment_group() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE gid uuid;
BEGIN
 IF TG_TABLE_NAME='supplier_payment_groups' THEN gid:=NEW.id;
 ELSIF TG_TABLE_NAME='supplier_settlements' THEN gid:=NEW.group_id;
 ELSE SELECT group_id INTO gid FROM supplier_settlements WHERE id=NEW.payment_id;
 END IF;
 IF gid IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(
 SELECT FROM supplier_payment_groups g JOIN supplier_settlements s ON s.group_id=g.id
 LEFT JOIN supplier_payment_corrections c ON c.payment_id=s.id
 WHERE g.id=gid GROUP BY g.id
 HAVING count(*) BETWEEN 2 AND 20 AND sum(s.amount)=g.total
 AND count(DISTINCT (s.supplier_id,s.actor_id,s.method,s.applied_on,s.reference))=1
 AND (count(c.id)=0 OR (count(c.id)=count(*) AND NOT bool_or(c.replaced)
 AND count(DISTINCT(c.actor_id,c.reason))=1)))
 THEN RAISE EXCEPTION 'Invalid split payment' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER verify_group AFTER INSERT ON supplier_payment_groups
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_payment_group();
CREATE CONSTRAINT TRIGGER verify_group_line AFTER INSERT ON supplier_settlements
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_payment_group();
CREATE CONSTRAINT TRIGGER verify_group_reversal AFTER INSERT ON supplier_payment_corrections
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_payment_group();

CREATE OR REPLACE FUNCTION check_supplier_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bill supplier_invoices%ROWTYPE;
BEGIN
 PERFORM 1 FROM suppliers WHERE id=NEW.supplier_id FOR UPDATE;
 SELECT * INTO STRICT bill FROM supplier_invoices WHERE id=NEW.invoice_id FOR UPDATE;
 IF EXISTS(SELECT FROM supplier_settlements s WHERE s.supplier_id=NEW.supplier_id
 AND (NEW.group_id IS NULL OR s.group_id IS DISTINCT FROM NEW.group_id) AND s.kind=NEW.kind AND s.reference=NEW.reference AND NOT EXISTS(
 SELECT FROM supplier_payment_corrections c WHERE c.payment_id=s.id))
 THEN RAISE EXCEPTION 'Duplicate active reference' USING ERRCODE='23505'; END IF;
 IF NEW.applied_on<bill.issued_on OR NEW.amount+
 (SELECT coalesce(sum(s.amount),0) FROM supplier_settlements s WHERE s.invoice_id=bill.id
 AND NOT EXISTS(SELECT FROM supplier_payment_corrections c WHERE c.payment_id=s.id))>bill.amount
 THEN RAISE EXCEPTION 'Invalid supplier allocation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
COMMIT;
