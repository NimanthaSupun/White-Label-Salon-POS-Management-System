BEGIN;
-- CreateTable
CREATE TABLE "commission_rules" (
    "id" UUID NOT NULL,
    "digest" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "rate" DECIMAL(16,4) NOT NULL,
    "effective_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "staff_id" UUID,
    "grade_id" UUID,
    "product_id" UUID,
    "service_id" UUID,
    "service_category_id" UUID,
    "product_category_id" UUID,
    "actor_id" UUID NOT NULL,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "line_id" UUID,
    "original_id" UUID,
    "reversal_line_id" UUID,
    "rule_id" UUID,
    "staff_id" UUID,
    "grade_id" UUID,
    "category_id" UUID,
    "channel" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "basis" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "commission_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "commission_rules_channel_target_effective_at_key" ON "commission_rules"("channel", "target", "effective_at");

-- CreateIndex
CREATE UNIQUE INDEX "commission_entries_line_id_key" ON "commission_entries"("line_id");

-- CreateIndex
CREATE UNIQUE INDEX "commission_entries_reversal_line_id_key" ON "commission_entries"("reversal_line_id");

-- CreateIndex
CREATE INDEX "commission_entries_staff_id_occurred_at_idx" ON "commission_entries"("staff_id", "occurred_at");

-- CreateIndex
CREATE INDEX "commission_entries_occurred_at_id_idx" ON "commission_entries"("occurred_at", "id");

-- CreateIndex
CREATE INDEX "commission_entries_original_id_idx" ON "commission_entries"("original_id");

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "staff_grades"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_service_category_id_fkey" FOREIGN KEY ("service_category_id") REFERENCES "service_categories"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_product_category_id_fkey" FOREIGN KEY ("product_category_id") REFERENCES "product_categories"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "sale_lines"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_original_id_fkey" FOREIGN KEY ("original_id") REFERENCES "commission_entries"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_reversal_line_id_fkey" FOREIGN KEY ("reversal_line_id") REFERENCES "reversal_lines"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "commission_rules"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE commission_rules ADD CHECK (
 channel IN ('SERVICE','RETAIL') AND isfinite(effective_at) AND rate>=0
 AND ((method='PERCENT' AND rate<=100) OR (method='FIXED' AND rate=round(rate,2))
      OR (method='DISABLED' AND rate=0))
 AND num_nonnulls(staff_id,grade_id,service_id,product_id,service_category_id,product_category_id)<=1
 AND (channel='SERVICE' OR (service_id IS NULL AND service_category_id IS NULL))
 AND (channel='RETAIL' OR (product_id IS NULL AND product_category_id IS NULL))
 AND target=coalesce('STAFF:'||staff_id,'ITEM:'||service_id,'ITEM:'||product_id,
    'CATEGORY:'||service_category_id,'CATEGORY:'||product_category_id,'GRADE:'||grade_id,'DEFAULT')
);
ALTER TABLE commission_entries ADD CHECK (
 channel IN ('SERVICE','RETAIL') AND quantity>0 AND basis>=0 AND isfinite(occurred_at)
 AND ((line_id IS NOT NULL AND original_id IS NULL AND reversal_line_id IS NULL
   AND amount BETWEEN 0 AND basis AND (
    (decision='UNASSIGNED' AND staff_id IS NULL AND rule_id IS NULL AND amount=0)
    OR (decision='NO_RULE' AND staff_id IS NOT NULL AND rule_id IS NULL AND amount=0)
    OR (decision='APPLIED' AND staff_id IS NOT NULL AND rule_id IS NOT NULL)))
   OR (line_id IS NULL AND original_id IS NOT NULL AND reversal_line_id IS NOT NULL
     AND decision='REVERSED' AND amount<=0))
);

CREATE FUNCTION immutable_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Commission records are immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER immutable_rule BEFORE UPDATE OR DELETE ON commission_rules
 FOR EACH ROW EXECUTE FUNCTION immutable_commission();
CREATE TRIGGER immutable_entry BEFORE UPDATE OR DELETE ON commission_entries
 FOR EACH ROW EXECUTE FUNCTION immutable_commission();

-- Only new postings create earnings. Rule versions are immutable, so rule_id
-- preserves the exact method, rate and target used at posting.
CREATE FUNCTION post_commissions() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE entry_count integer;
BEGIN
 WITH source AS (
   SELECT l.id,l.staff_id,l.quantity,s.grade_id,coalesce(v.category_id,p.category_id) AS category_id,
      coalesce(l.service_id,l.product_id) AS item_id,
      CASE WHEN l.service_id IS NULL THEN 'RETAIL' ELSE 'SERVICE' END AS channel,
      l.net_amount-CASE WHEN t.mode='INCLUSIVE' THEN l.tax_amount ELSE 0 END AS basis
   FROM sale_lines l LEFT JOIN staff s ON s.id=l.staff_id
   LEFT JOIN services v ON v.id=l.service_id LEFT JOIN products p ON p.id=l.product_id
   LEFT JOIN tax_policies t ON t.id=NEW.tax_policy_id WHERE l.sale_id=NEW.id
 )
 INSERT INTO commission_entries(line_id,staff_id,grade_id,category_id,channel,quantity,
       basis,rule_id,decision,amount,occurred_at)
 SELECT l.id,l.staff_id,l.grade_id,l.category_id,l.channel,l.quantity,l.basis,r.id,
   CASE WHEN l.staff_id IS NULL THEN 'UNASSIGNED' WHEN r.id IS NULL THEN 'NO_RULE' ELSE 'APPLIED' END,
   least(l.basis,round(CASE r.method WHEN 'PERCENT' THEN l.basis*r.rate*0.01
      WHEN 'FIXED' THEN l.quantity*r.rate ELSE 0 END,2)),NEW.posted_at
 FROM source l LEFT JOIN LATERAL (
   -- Select the latest version at each priority BEFORE discarding disabled rules.
   SELECT latest.* FROM unnest(ARRAY['STAFF:'||l.staff_id,'ITEM:'||l.item_id,
      'CATEGORY:'||l.category_id,'GRADE:'||l.grade_id,'DEFAULT']) WITH ORDINALITY AS scope(target,priority)
   CROSS JOIN LATERAL (
     SELECT id,method,rate FROM commission_rules
     WHERE channel=l.channel AND target=scope.target AND effective_at<=NEW.posted_at
     ORDER BY effective_at DESC LIMIT 1
   ) latest
   WHERE latest.method<>'DISABLED' AND l.staff_id IS NOT NULL
   ORDER BY scope.priority LIMIT 1
 ) r ON true;
 GET DIAGNOSTICS entry_count = ROW_COUNT;
 INSERT INTO audit_events("actorUserId",action,"targetType","targetId",changes)
 VALUES (NEW.posted_by_user_id,'commission.posted','Sale',NEW.id::text,jsonb_build_object('lines',entry_count));
 RETURN NEW;
END $$;
CREATE TRIGGER commission_on_post AFTER INSERT OR UPDATE ON sales
 FOR EACH ROW WHEN (NEW.status='POSTED') EXECUTE FUNCTION post_commissions();

CREATE FUNCTION reverse_commission() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 earned commission_entries%ROWTYPE;
 correction sale_reversals%ROWTYPE;
 previous numeric;
 units numeric;
 cumulative numeric;
BEGIN
 SELECT * INTO earned FROM commission_entries WHERE line_id=NEW.line_id FOR UPDATE;
 IF NOT FOUND THEN RETURN NEW; END IF; -- Pre-module sale.
 SELECT * INTO STRICT correction FROM sale_reversals WHERE id=NEW.reversal_id;
 SELECT coalesce(sum(quantity),0)+NEW.quantity,coalesce(-sum(amount),0)
    INTO units,previous FROM commission_entries WHERE original_id=earned.id;
 IF units>earned.quantity THEN
    RAISE EXCEPTION 'Excess commission reversal' USING ERRCODE='23514';
 END IF;
 -- Half-up cumulative cents, independent of the current rate or staff grade.
 cumulative:=div(earned.amount*200*units+earned.quantity,2*earned.quantity)*0.01;
 INSERT INTO commission_entries(original_id,reversal_line_id,staff_id,grade_id,category_id,
    channel,quantity,basis,rule_id,decision,amount,occurred_at)
 VALUES (earned.id,NEW.id,earned.staff_id,earned.grade_id,earned.category_id,earned.channel,
    NEW.quantity,NEW.amount-NEW.tax,earned.rule_id,'REVERSED',previous-cumulative,correction.created_at);
 INSERT INTO audit_events("actorUserId",action,"targetType","targetId",changes)
 VALUES(correction.actor_id,'commission.reversed','Sale',correction.sale_id::text,
    jsonb_build_object('reversalLineId',NEW.id,'originalId',earned.id));
 RETURN NEW;
END $$;
CREATE TRIGGER commission_on_reversal AFTER INSERT ON reversal_lines
 FOR EACH ROW EXECUTE FUNCTION reverse_commission();
COMMIT;
