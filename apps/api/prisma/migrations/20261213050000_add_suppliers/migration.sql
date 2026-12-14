BEGIN;

CREATE TABLE "suppliers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(160) NOT NULL,
    "phone" VARCHAR(32),
    "email" VARCHAR(254),
    "address" VARCHAR(500),
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "suppliers_name_valid" CHECK ("name" ~ '[^[:space:]]' AND "name" !~ '[[:cntrl:]]'),
    CONSTRAINT "suppliers_phone_valid" CHECK ("phone" ~ '[0-9]' AND "phone" !~ '[[:cntrl:]]'),
    CONSTRAINT "suppliers_email_valid" CHECK ("email" ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+[.][^@[:space:][:cntrl:]]+$'),
    CONSTRAINT "suppliers_address_valid" CHECK ("address" ~ '[^[:space:]]' AND replace("address", chr(10), '') !~ '[[:cntrl:]]')
);

CREATE INDEX "suppliers_status_name_idx" ON "suppliers" ("archived_at", "name", "id");

COMMIT;
