BEGIN;

CREATE TYPE "goods_receipt_status" AS ENUM ('DRAFT', 'POSTED');
CREATE SEQUENCE "goods_receipt_number_seq";

CREATE TABLE "stock_locations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "kind" VARCHAR(12) NOT NULL DEFAULT 'RETAIL',
    "archived_at" TIMESTAMPTZ(3),
    CONSTRAINT "stock_locations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_locations_kind_check" CHECK ("kind" = 'RETAIL'),
    CONSTRAINT "stock_locations_names_check" CHECK ("code" ~ '[^[:space:]]' AND "name" ~ '[^[:space:]]')
);
CREATE UNIQUE INDEX "stock_locations_code_key" ON "stock_locations" ("code");
INSERT INTO "stock_locations" ("code", "name") VALUES ('RETAIL', 'Retail stock');

CREATE TABLE "goods_receipts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "supplier_id" UUID NOT NULL REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "supplier_reference" VARCHAR(100),
    "supplier_name_snapshot" VARCHAR(160),
    "received_on" DATE NOT NULL CHECK (isfinite("received_on")),
    "status" "goods_receipt_status" NOT NULL DEFAULT 'DRAFT',
    "receipt_number" BIGINT CHECK ("receipt_number" > 0),
    "total_cost" NUMERIC(14,2) CHECK ("total_cost" BETWEEN 0 AND 999999999999.99),
    "created_by_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "posted_by_user_id" UUID REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "posted_at" TIMESTAMPTZ(3),
    "posting_revision" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "goods_receipts_posting_fields" CHECK (
        num_nonnulls("receipt_number", "supplier_name_snapshot", "total_cost", "posted_by_user_id", "posted_at", "posting_revision")
        = CASE WHEN "status" = 'POSTED' THEN 6 ELSE 0 END
    )
);
CREATE UNIQUE INDEX "goods_receipts_receipt_number_key" ON "goods_receipts" ("receipt_number");
CREATE INDEX "goods_receipts_supplier_date_idx" ON "goods_receipts" ("supplier_id", "received_on");
CREATE INDEX "goods_receipts_status_updated_idx" ON "goods_receipts" ("status", "updated_at", "id");

CREATE TABLE "goods_receipt_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "receipt_id" UUID NOT NULL REFERENCES "goods_receipts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "line_number" INTEGER NOT NULL CHECK ("line_number" > 0),
    "product_id" UUID NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "location_id" UUID NOT NULL REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "quantity" NUMERIC(14,3) NOT NULL CHECK ("quantity" BETWEEN 0.001 AND 99999999999.999),
    "unit_cost" NUMERIC(14,2) NOT NULL CHECK ("unit_cost" BETWEEN 0 AND 999999999999.99),
    "selling_price_snapshot" NUMERIC(14,2) NOT NULL CHECK ("selling_price_snapshot" BETWEEN 0 AND 999999999999.99),
    "product_name_snapshot" VARCHAR(160) NOT NULL,
    "sku_snapshot" VARCHAR(48) NOT NULL,
    "unit_snapshot" VARCHAR(24) NOT NULL,
    CONSTRAINT "goods_receipt_lines_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "goods_receipt_lines_receipt_id_line_number_key" ON "goods_receipt_lines" ("receipt_id", "line_number");
CREATE UNIQUE INDEX "goods_receipt_lines_stock_origin_key" ON "goods_receipt_lines" ("id", "product_id", "location_id");
CREATE INDEX "goods_receipt_lines_product_id_idx" ON "goods_receipt_lines" ("product_id");

CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "product_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL DEFAULT 'RECEIPT' CHECK ("kind" = 'RECEIPT'),
    "quantity_delta" NUMERIC(14,3) NOT NULL CHECK ("quantity_delta" BETWEEN 0.001 AND 99999999999.999),
    "value_delta" NUMERIC(20,6) NOT NULL CHECK ("value_delta" BETWEEN 0 AND 99999999999999.999999),
    "goods_receipt_line_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_movements_receipt_origin_fkey" FOREIGN KEY ("goods_receipt_line_id", "product_id", "location_id")
        REFERENCES "goods_receipt_lines"("id", "product_id", "location_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "stock_movements_origin_key" ON "stock_movements" ("goods_receipt_line_id", "product_id", "location_id");
CREATE INDEX "stock_movements_product_history_idx" ON "stock_movements" ("product_id", "location_id", "occurred_at", "id");
CREATE INDEX "stock_movements_history_idx" ON "stock_movements" ("occurred_at", "id");

CREATE FUNCTION "reject_posted_goods_receipt_changes"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Posted goods receipts are immutable' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER "goods_receipts_immutable" BEFORE UPDATE OR DELETE ON "goods_receipts"
FOR EACH ROW WHEN (OLD."status" = 'POSTED') EXECUTE FUNCTION "reject_posted_goods_receipt_changes"();

CREATE FUNCTION "check_goods_receipt_line_draft"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_id UUID; parent_status goods_receipt_status;
BEGIN
    IF TG_OP = 'INSERT' THEN parent_id := NEW."receipt_id";
    ELSE parent_id := OLD."receipt_id";
    END IF;
    IF TG_OP = 'UPDATE' AND NEW."receipt_id" IS DISTINCT FROM OLD."receipt_id" THEN
        RAISE EXCEPTION 'Receipt line cannot change its parent' USING ERRCODE = '23514';
    END IF;
    SELECT "status" INTO parent_status FROM "goods_receipts" WHERE "id" = parent_id FOR UPDATE;
    IF parent_status IS DISTINCT FROM 'DRAFT' THEN
        RAISE EXCEPTION 'Only a draft goods receipt can change lines' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "goods_receipt_lines_draft_only" BEFORE INSERT OR UPDATE OR DELETE ON "goods_receipt_lines"
FOR EACH ROW EXECUTE FUNCTION "check_goods_receipt_line_draft"();

CREATE FUNCTION "check_receipt_stock_movement"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE origin RECORD;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION 'Stock movements are immutable' USING ERRCODE = '23514';
    END IF;
    SELECT l."quantity", l."unit_cost", r."status", r."posted_at", r."posted_by_user_id"
        INTO origin FROM "goods_receipt_lines" l JOIN "goods_receipts" r ON r."id" = l."receipt_id"
        WHERE l."id" = NEW."goods_receipt_line_id";
    IF NOT FOUND OR origin."status" <> 'POSTED' OR NEW."quantity_delta" <> origin."quantity"
        OR NEW."value_delta" <> origin."quantity" * origin."unit_cost"
        OR NEW."occurred_at" <> origin."posted_at" OR NEW."actor_user_id" <> origin."posted_by_user_id" THEN
        RAISE EXCEPTION 'Stock movement must match the posted receipt line' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "stock_movements_validate_origin" BEFORE INSERT OR UPDATE OR DELETE ON "stock_movements"
FOR EACH ROW EXECUTE FUNCTION "check_receipt_stock_movement"();

CREATE FUNCTION "reconcile_posted_goods_receipt"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE line_count INTEGER; movement_count INTEGER; total NUMERIC;
BEGIN
    SELECT count(*), count(m."id"), sum(round(l."quantity" * l."unit_cost", 2))
    INTO line_count, movement_count, total
    FROM "goods_receipt_lines" l
    LEFT JOIN "stock_movements" m ON m."goods_receipt_line_id" = l."id"
        AND m."product_id" = l."product_id" AND m."location_id" = l."location_id"
    WHERE l."receipt_id" = NEW."id";
    IF line_count = 0 OR line_count <> movement_count OR NEW."total_cost" IS DISTINCT FROM total THEN
        RAISE EXCEPTION 'Posted receipt must reconcile with stock movements' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER "goods_receipts_reconcile_posting" AFTER INSERT OR UPDATE ON "goods_receipts"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."status" = 'POSTED')
EXECUTE FUNCTION "reconcile_posted_goods_receipt"();

COMMIT;
