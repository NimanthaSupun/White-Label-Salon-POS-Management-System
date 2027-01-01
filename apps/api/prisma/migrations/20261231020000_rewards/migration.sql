-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "payment_method" ADD VALUE 'VOUCHER';
ALTER TYPE "payment_method" ADD VALUE 'POINTS';

-- CreateTable
CREATE TABLE "gift_vouchers" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "digest" CHAR(64) NOT NULL,
    "suffix" CHAR(4) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "expires_on" DATE NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "gift_vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voucher_cancellations" (
    "id" UUID NOT NULL,
    "voucher_id" UUID NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "voucher_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_policies" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "threshold" DECIMAL(14,2) NOT NULL,
    "effective_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "loyalty_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_rewards" (
    "sale_id" UUID NOT NULL,
    "voucher_id" UUID,
    "policy_id" UUID,
    "earned" BIGINT NOT NULL,

    CONSTRAINT "sale_rewards_pkey" PRIMARY KEY ("sale_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "gift_vouchers_digest_key" ON "gift_vouchers"("digest");

-- CreateIndex
CREATE INDEX "gift_vouchers_customer_id_idx" ON "gift_vouchers"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "voucher_cancellations_voucher_id_key" ON "voucher_cancellations"("voucher_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_policies_sequence_key" ON "loyalty_policies"("sequence");

-- CreateIndex
CREATE INDEX "sale_rewards_voucher_id_idx" ON "sale_rewards"("voucher_id");

-- AddForeignKey
ALTER TABLE "gift_vouchers" ADD CONSTRAINT "gift_vouchers_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "voucher_cancellations" ADD CONSTRAINT "voucher_cancellations_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "gift_vouchers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_rewards" ADD CONSTRAINT "sale_rewards_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_rewards" ADD CONSTRAINT "sale_rewards_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "gift_vouchers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_rewards" ADD CONSTRAINT "sale_rewards_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "loyalty_policies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE gift_vouchers ADD CHECK(amount>0 AND expires_on >= (issued_at AT TIME ZONE 'Asia/Colombo')::date);
ALTER TABLE loyalty_policies ADD CHECK(threshold=0 OR threshold>=1);
ALTER TABLE sale_rewards ADD CHECK(earned>=0 AND (policy_id IS NOT NULL OR earned=0));
CREATE TRIGGER protect_voucher BEFORE UPDATE OR DELETE ON gift_vouchers FOR EACH ROW EXECUTE FUNCTION immutable_finance();
CREATE TRIGGER protect_cancellation BEFORE UPDATE OR DELETE ON voucher_cancellations FOR EACH ROW EXECUTE FUNCTION immutable_finance();
CREATE TRIGGER protect_loyalty BEFORE UPDATE OR DELETE ON loyalty_policies FOR EACH ROW EXECUTE FUNCTION immutable_finance();
CREATE TRIGGER protect_reward BEFORE UPDATE OR DELETE ON sale_rewards FOR EACH ROW EXECUTE FUNCTION immutable_finance();

-- Each payment can have several independent corrections.
CREATE VIEW reward_payments AS
 SELECT p.sale_id,p.method::text AS method,p.amount-coalesce(sum(rp.amount),0) AS used
 FROM payments p LEFT JOIN reversal_payments rp ON rp.payment_id=p.id
 WHERE p.method::text IN ('POINTS','VOUCHER') GROUP BY p.id;

CREATE VIEW voucher_balances AS
 SELECT v.id,v.customer_id,v.amount-coalesce(sum(p.used),0) AS remaining,
 c.id IS NOT NULL AS cancelled
 FROM gift_vouchers v LEFT JOIN voucher_cancellations c ON c.voucher_id=v.id
 LEFT JOIN sale_rewards w ON w.voucher_id=v.id
 LEFT JOIN reward_payments p ON p.sale_id=w.sale_id AND p.method='VOUCHER'
 GROUP BY v.id,c.id;

-- Compute clawback cumulatively to avoid rounding each fractional return independently.
CREATE VIEW loyalty_entries AS
 SELECT s.customer_id,s.id AS sale_id,s.posted_at,w.earned AS original,
 coalesce(p.used,0)*100 AS spent,
 CASE WHEN coalesce(l.threshold,0)=0 THEN 0
 ELSE floor(greatest(0,s.total-s.tax_amount-coalesce(p.used,0)-coalesce((
   SELECT sum(rl.amount-rl.tax) FROM sale_reversals r JOIN reversal_lines rl ON rl.reversal_id=r.id WHERE r.sale_id=s.id
 ),0))/l.threshold) END AS earned
 FROM sale_rewards w JOIN sales s ON s.id=w.sale_id
 LEFT JOIN loyalty_policies l ON l.id=w.policy_id
 LEFT JOIN reward_payments p ON p.sale_id=s.id AND p.method='POINTS'
 WHERE s.customer_id IS NOT NULL AND (w.policy_id IS NOT NULL OR p.sale_id IS NOT NULL);
