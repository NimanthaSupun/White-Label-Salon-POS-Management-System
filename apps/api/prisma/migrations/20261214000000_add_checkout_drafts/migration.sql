BEGIN;
-- CreateEnum
CREATE TYPE "sale_status" AS ENUM ('DRAFT');

-- CreateTable
CREATE TABLE "sales" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "appointment_id" UUID,
    "customer_id" UUID,
    "cashier_user_id" UUID NOT NULL,
    "status" "sale_status" NOT NULL DEFAULT 'DRAFT',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'LKR',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sale_id" UUID NOT NULL,
    "service_id" UUID,
    "product_id" UUID,
    "appointment_service_id" UUID,
    "staff_id" UUID,
    "quantity" DECIMAL(14,3) NOT NULL,
    "name_snapshot" VARCHAR(160) NOT NULL,
    "unit_snapshot" VARCHAR(24) NOT NULL,
    "variable_price" BOOLEAN NOT NULL DEFAULT false,
    "unit_price" DECIMAL(14,2),
    "request_hash" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_appointment_id_key" ON "sales"("appointment_id");

-- CreateIndex
CREATE INDEX "sales_customer_id_idx" ON "sales"("customer_id");

-- CreateIndex
CREATE INDEX "sales_status_updated_at_id_idx" ON "sales"("status", "updated_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_lines_appointment_service_id_key" ON "sale_lines"("appointment_service_id");

-- CreateIndex
CREATE INDEX "sale_lines_sale_id_created_at_id_idx" ON "sale_lines"("sale_id", "created_at", "id");

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_cashier_user_id_fkey" FOREIGN KEY ("cashier_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_appointment_service_id_fkey" FOREIGN KEY ("appointment_service_id") REFERENCES "appointment_services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "sales" ADD CONSTRAINT "sales_currency_lkr" CHECK ("currency" = 'LKR');

ALTER TABLE "sale_lines"
    ADD CONSTRAINT "sale_lines_one_item" CHECK (num_nonnulls("service_id", "product_id") = 1),
    ADD CONSTRAINT "sale_lines_quantity" CHECK (
        "quantity" BETWEEN 0.001 AND 999.999 AND (
            "service_id" IS NULL OR ("quantity" = trunc("quantity") AND "staff_id" IS NOT NULL)
        )
    ),
    ADD CONSTRAINT "sale_lines_price" CHECK (
        ("variable_price" AND "service_id" IS NOT NULL OR NOT "variable_price" AND "unit_price" IS NOT NULL)
        AND ("unit_price" BETWEEN 0 AND 999999999999.99 OR "unit_price" IS NULL)
    ),
    ADD CONSTRAINT "sale_lines_appointment_quantity" CHECK (
        "appointment_service_id" IS NULL OR ("service_id" IS NOT NULL AND "quantity" = 1)
    ),
    ADD CONSTRAINT "sale_lines_request_shape" CHECK (
        ("appointment_service_id" IS NULL AND "request_hash" IS NOT NULL AND "request_hash" ~ '^[a-f0-9]{64}$')
        OR ("appointment_service_id" IS NOT NULL AND "request_hash" IS NULL)
    );
COMMIT;
