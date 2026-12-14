BEGIN;

-- CreateEnum
CREATE TYPE "payment_method" AS ENUM ('CASH', 'CARD', 'BANK_TRANSFER');

-- AlterEnum
ALTER TYPE "sale_status" ADD VALUE 'POSTED';

-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "sale_line_id" UUID,
ALTER COLUMN "value_delta" DROP NOT NULL,
ALTER COLUMN "goods_receipt_line_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "customer_name_snapshot" VARCHAR(160),
ADD COLUMN     "post_request_hash" VARCHAR(64),
ADD COLUMN     "post_request_id" UUID,
ADD COLUMN     "posted_at" TIMESTAMPTZ(3),
ADD COLUMN     "posted_by_user_id" UUID,
ADD COLUMN     "receipt_number" BIGINT,
ADD COLUMN     "total" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "sale_lines" ADD COLUMN     "staff_name_snapshot" VARCHAR(160),
ADD COLUMN     "stock_location_id" UUID;

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sale_id" UUID NOT NULL,
    "method" "payment_method" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "cash_tendered" DECIMAL(14,2),
    "reference" VARCHAR(40),

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payments_sale_id_method_key" ON "payments"("sale_id", "method");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_sale_origin_key" ON "stock_movements"("sale_line_id", "product_id", "location_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_receipt_number_key" ON "sales"("receipt_number");

-- CreateIndex
CREATE UNIQUE INDEX "sales_post_request_id_key" ON "sales"("post_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_lines_stock_origin_key" ON "sale_lines"("id", "product_id", "stock_location_id");

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_sale_origin_fkey" FOREIGN KEY ("sale_line_id", "product_id", "location_id") REFERENCES "sale_lines"("id", "product_id", "stock_location_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_posted_by_user_id_fkey" FOREIGN KEY ("posted_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_stock_location_id_fkey" FOREIGN KEY ("stock_location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE SEQUENCE "sale_receipt_number_seq";

ALTER TABLE "sales" ADD CONSTRAINT "sales_posting_shape" CHECK (
  num_nonnulls("receipt_number","total","posted_at","posted_by_user_id","post_request_id","post_request_hash")
    = CASE WHEN "status"::text = 'POSTED' THEN 6 ELSE 0 END
  AND ("receipt_number" IS NULL OR "receipt_number" > 0)
  AND ("total" IS NULL OR "total" BETWEEN 0 AND 999999999999.99)
  AND ("post_request_hash" IS NULL OR "post_request_hash" ~ '^[a-f0-9]{64}$')
  AND ("status"::text <> 'DRAFT' OR "customer_name_snapshot" IS NULL)
);

ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_and_details" CHECK (
  "amount" BETWEEN 0.01 AND 999999999999.99 AND (
    ("method" = 'CASH' AND "reference" IS NULL AND "cash_tendered" IS NOT NULL
      AND "cash_tendered" BETWEEN "amount" AND 999999999999.99)
    OR ("method" <> 'CASH' AND "cash_tendered" IS NULL AND "reference" IS NOT NULL
      AND "reference" ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{4,39}$'
      AND regexp_replace("reference", '[._/-]', '', 'g') !~ '[0-9]{13,}')
  )
);

ALTER TABLE "stock_movements"
  DROP CONSTRAINT "stock_movements_kind_check",
  DROP CONSTRAINT "stock_movements_quantity_delta_check",
  DROP CONSTRAINT "stock_movements_value_delta_check",
  ADD CONSTRAINT "stock_movements_origin_shape" CHECK (
    ("kind" = 'RECEIPT' AND "goods_receipt_line_id" IS NOT NULL AND "sale_line_id" IS NULL
      AND "quantity_delta" BETWEEN 0.001 AND 99999999999.999 AND "value_delta" IS NOT NULL
      AND "value_delta" BETWEEN 0 AND 99999999999999.999999)
    OR ("kind" = 'SALE' AND "goods_receipt_line_id" IS NULL AND "sale_line_id" IS NOT NULL
      AND "quantity_delta" BETWEEN -999.999 AND -0.001 AND "value_delta" IS NULL)
  );

CREATE FUNCTION "reject_posted_sale_changes"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Posted sales are immutable' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER "sales_immutable" BEFORE UPDATE OR DELETE ON "sales"
FOR EACH ROW WHEN (OLD."status"::text = 'POSTED') EXECUTE FUNCTION "reject_posted_sale_changes"();

CREATE FUNCTION "check_sale_line_draft"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_id uuid; state text;
BEGIN
  IF TG_OP = 'INSERT' THEN parent_id := NEW."sale_id"; ELSE parent_id := OLD."sale_id"; END IF;
  IF TG_OP = 'UPDATE' AND OLD."sale_id" <> NEW."sale_id" THEN
    RAISE EXCEPTION 'Sale lines cannot move between sales' USING ERRCODE = '23514';
  END IF;
  SELECT "status"::text INTO state FROM "sales" WHERE "id" = parent_id FOR UPDATE;
  IF state IS DISTINCT FROM 'DRAFT' THEN
    RAISE EXCEPTION 'Only draft sale lines can change' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "sale_lines_draft_only" BEFORE INSERT OR UPDATE OR DELETE ON "sale_lines"
FOR EACH ROW EXECUTE FUNCTION "check_sale_line_draft"();

CREATE FUNCTION "check_sale_payment"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Sale payments are immutable' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "sales" WHERE "id" = NEW."sale_id" AND "status"::text = 'POSTED') THEN
    RAISE EXCEPTION 'Payments require a posted sale' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "payments_posted_only" BEFORE INSERT OR UPDATE OR DELETE ON "payments"
FOR EACH ROW EXECUTE FUNCTION "check_sale_payment"();

CREATE FUNCTION "reconcile_sale_payments"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT sum("amount") FROM "payments" WHERE "sale_id" = NEW."sale_id")
    IS DISTINCT FROM (SELECT "total" FROM "sales" WHERE "id" = NEW."sale_id") THEN
    RAISE EXCEPTION 'Payments must equal the posted sale total' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER "payments_reconcile_sale" AFTER INSERT ON "payments"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "reconcile_sale_payments"();

CREATE OR REPLACE FUNCTION "check_receipt_stock_movement"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE origin record; available numeric;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Stock movements are immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW."kind" = 'RECEIPT' THEN
    SELECT l."quantity", l."unit_cost", r."status", r."posted_at", r."posted_by_user_id"
      INTO origin FROM "goods_receipt_lines" l JOIN "goods_receipts" r ON r."id" = l."receipt_id"
      WHERE l."id" = NEW."goods_receipt_line_id";
    IF NOT FOUND OR origin."status" <> 'POSTED' OR NEW."quantity_delta" <> origin."quantity"
      OR NEW."value_delta" IS DISTINCT FROM (origin."quantity" * origin."unit_cost")
      OR NEW."occurred_at" <> origin."posted_at" OR NEW."actor_user_id" <> origin."posted_by_user_id" THEN
      RAISE EXCEPTION 'Stock movement must match the posted receipt line' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW."kind" = 'SALE' THEN
    SELECT l."quantity", s."status", s."posted_at", s."posted_by_user_id"
      INTO origin FROM "sale_lines" l JOIN "sales" s ON s."id" = l."sale_id"
      JOIN "stock_locations" location ON location."id" = l."stock_location_id"
      WHERE l."id" = NEW."sale_line_id" AND l."product_id" = NEW."product_id"
        AND location."id" = NEW."location_id" AND location."kind" = 'RETAIL';
    IF NOT FOUND OR origin."status"::text <> 'POSTED' OR NEW."quantity_delta" <> -origin."quantity"
      OR NEW."occurred_at" <> origin."posted_at" OR NEW."actor_user_id" <> origin."posted_by_user_id" THEN
      RAISE EXCEPTION 'Stock movement must match the posted sale line' USING ERRCODE = '23514';
    END IF;
    PERFORM 1 FROM "products" WHERE "id" = NEW."product_id" FOR UPDATE;
    SELECT COALESCE(sum("quantity_delta"), 0) INTO available FROM "stock_movements"
      WHERE "product_id" = NEW."product_id" AND "location_id" = NEW."location_id";
    IF available + NEW."quantity_delta" < 0 THEN
      RAISE EXCEPTION 'Insufficient retail stock' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION "reconcile_posted_sale"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE line_count integer; priced_count integer; retail_count integer; movement_count integer; line_total numeric; tendered numeric;
BEGIN
  SELECT count(*), count(l."unit_price"), count(l."product_id"), count(m."id"),
         sum(round(l."quantity" * l."unit_price", 2))
    INTO line_count, priced_count, retail_count, movement_count, line_total
    FROM "sale_lines" l LEFT JOIN "stock_movements" m ON m."sale_line_id" = l."id"
      AND m."product_id" = l."product_id" AND m."location_id" = l."stock_location_id"
    WHERE l."sale_id" = NEW."id";
  SELECT COALESCE(sum("amount"), 0) INTO tendered FROM "payments" WHERE "sale_id" = NEW."id";
  IF line_count = 0 OR priced_count <> line_count OR movement_count <> retail_count
    OR line_total IS DISTINCT FROM NEW."total" OR tendered IS DISTINCT FROM NEW."total" THEN
    RAISE EXCEPTION 'Posted sale must reconcile with its lines, payments, and stock movements' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER "sales_reconcile_posting" AFTER INSERT OR UPDATE ON "sales"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."status"::text = 'POSTED')
EXECUTE FUNCTION "reconcile_posted_sale"();

COMMIT;
