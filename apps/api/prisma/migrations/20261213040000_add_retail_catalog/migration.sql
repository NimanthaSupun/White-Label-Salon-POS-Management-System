BEGIN;

CREATE TABLE "product_categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_categories_name_valid" CHECK ("name" ~ '[^[:space:]]' AND "name" !~ '[[:cntrl:]]')
);

CREATE TABLE "products" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "category_id" UUID,
    "sku" VARCHAR(48) NOT NULL,
    "barcode" VARCHAR(64),
    "name" VARCHAR(160) NOT NULL,
    "unit" VARCHAR(24) NOT NULL,
    "selling_price" DECIMAL(14,2) NOT NULL,
    "reorder_level" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id")
        REFERENCES "product_categories"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "products_sku_valid" CHECK ("sku" ~ '[^[:space:]]' AND "sku" !~ '[[:cntrl:]]'),
    CONSTRAINT "products_barcode_valid" CHECK ("barcode" IS NULL OR (
        "barcode" = btrim("barcode") AND "barcode" ~ '[^[:space:]]' AND "barcode" !~ '[[:cntrl:]]'
    )),
    CONSTRAINT "products_name_valid" CHECK ("name" ~ '[^[:space:]]' AND "name" !~ '[[:cntrl:]]'),
    CONSTRAINT "products_unit_valid" CHECK ("unit" ~ '[^[:space:]]' AND "unit" !~ '[[:cntrl:]]'),
    CONSTRAINT "products_selling_price_range" CHECK ("selling_price" BETWEEN 0 AND 999999999999.99),
    CONSTRAINT "products_reorder_level_range" CHECK ("reorder_level" BETWEEN 0 AND 99999999999.999)
);

CREATE UNIQUE INDEX "product_categories_name_unique" ON "product_categories" (lower(btrim("name")));
CREATE UNIQUE INDEX "products_sku_unique" ON "products" (lower(btrim("sku")));
CREATE UNIQUE INDEX "products_barcode_key" ON "products" ("barcode");
CREATE INDEX "product_categories_active_name_idx" ON "product_categories" ("active", "name", "id");
CREATE INDEX "products_active_name_idx" ON "products" ("active", "name", "id");
CREATE INDEX "products_category_active_idx" ON "products" ("category_id", "active");

COMMIT;
