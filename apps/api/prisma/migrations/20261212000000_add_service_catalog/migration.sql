BEGIN;

CREATE TYPE "service_price_mode" AS ENUM ('FIXED', 'VARIABLE');

CREATE TABLE "service_categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_categories_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "service_categories_name_nonblank" CHECK ("name" ~ '[^[:space:]]'),
    CONSTRAINT "service_categories_sort_order_nonnegative" CHECK ("sort_order" >= 0)
);

CREATE TABLE "services" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "category_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "price_mode" "service_price_mode" NOT NULL DEFAULT 'FIXED',
    "base_price" DECIMAL(14,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "services_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "services_category_id_fkey" FOREIGN KEY ("category_id")
      REFERENCES "service_categories"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "services_name_nonblank" CHECK ("name" ~ '[^[:space:]]'),
    CONSTRAINT "services_code_nonblank" CHECK ("code" ~ '[^[:space:]]'),
    CONSTRAINT "services_duration_positive" CHECK ("duration_minutes" > 0),
    CONSTRAINT "services_base_price_range" CHECK ("base_price" BETWEEN 0 AND 999999999999.99)
);

CREATE UNIQUE INDEX "service_categories_name_unique" ON "service_categories"(lower(btrim("name")));
CREATE UNIQUE INDEX "services_code_unique" ON "services"(lower(btrim("code")));
CREATE INDEX "services_category_active_idx" ON "services"("category_id", "active");

COMMIT;
