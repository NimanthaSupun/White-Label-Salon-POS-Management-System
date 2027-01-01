-- CreateTable
CREATE TABLE "package_plans" (
    "id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "service_name" VARCHAR(160) NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "paid" INTEGER NOT NULL,
    "bonus" INTEGER NOT NULL,
    "days" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "package_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_passes" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_on" DATE NOT NULL,

    CONSTRAINT "customer_passes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pass_cancellations" (
    "id" UUID NOT NULL,
    "pass_id" UUID NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pass_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pass_uses" (
    "original_price" DECIMAL(14,2) NOT NULL CHECK (original_price>0),
    "line_id" UUID NOT NULL,
    "pass_id" UUID NOT NULL,
    "bonus" BOOLEAN NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "pass_uses_pkey" PRIMARY KEY ("line_id")
);

-- CreateIndex
CREATE INDEX "customer_passes_customer_id_idx" ON "customer_passes"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "pass_cancellations_pass_id_key" ON "pass_cancellations"("pass_id");

-- CreateIndex
CREATE INDEX "pass_uses_pass_id_idx" ON "pass_uses"("pass_id");

-- AddForeignKey
ALTER TABLE "package_plans" ADD CONSTRAINT "package_plans_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "customer_passes" ADD CONSTRAINT "customer_passes_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "customer_passes" ADD CONSTRAINT "customer_passes_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "package_plans"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "pass_cancellations" ADD CONSTRAINT "pass_cancellations_pass_id_fkey" FOREIGN KEY ("pass_id") REFERENCES "customer_passes"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "pass_uses" ADD CONSTRAINT "pass_uses_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "sale_lines"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "pass_uses" ADD CONSTRAINT "pass_uses_pass_id_fkey" FOREIGN KEY ("pass_id") REFERENCES "customer_passes"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE package_plans ADD CHECK (kind IN ('PACKAGE','MEMBERSHIP') AND paid BETWEEN 1 AND 500 AND bonus BETWEEN 0 AND 500 AND days BETWEEN 1 AND 3650 AND price>0 AND price*paid<=999999999999.99);
ALTER TABLE pass_uses ADD CHECK (amount>=0 AND bonus=(amount=0));
CREATE TRIGGER immutable_plan BEFORE UPDATE OR DELETE ON package_plans FOR EACH ROW EXECUTE FUNCTION immutable_finance();
CREATE TRIGGER immutable_pass BEFORE UPDATE OR DELETE ON customer_passes FOR EACH ROW EXECUTE FUNCTION immutable_finance();
CREATE TRIGGER immutable_pass_use BEFORE UPDATE OR DELETE ON pass_uses FOR EACH ROW EXECUTE FUNCTION immutable_finance();
CREATE TRIGGER immutable_pass_cancel BEFORE UPDATE OR DELETE ON pass_cancellations FOR EACH ROW EXECUTE FUNCTION immutable_finance();

CREATE VIEW pass_balances AS
 SELECT cp.id,cp.customer_id,pp.price,pp.paid-count(u.line_id) FILTER (WHERE NOT u.bonus AND v.id IS NULL) AS paid_left,
 pp.bonus-count(u.line_id) FILTER (WHERE u.bonus AND v.id IS NULL) AS bonus_left
 FROM customer_passes cp JOIN package_plans pp ON pp.id=cp.plan_id
 LEFT JOIN pass_uses u ON u.pass_id=cp.id LEFT JOIN sale_lines l ON l.id=u.line_id
 LEFT JOIN sale_reversals v ON v.sale_id=l.sale_id AND v.kind='VOID'
 WHERE NOT EXISTS (SELECT FROM pass_cancellations c WHERE c.pass_id=cp.id)
 GROUP BY cp.id,pp.id;
