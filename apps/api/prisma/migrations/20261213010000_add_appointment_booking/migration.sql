BEGIN;

CREATE TYPE "appointment_status" AS ENUM ('BOOKED', 'ARRIVED', 'IN_SERVICE', 'COMPLETED', 'CANCELLED');
CREATE TYPE "appointment_source" AS ENUM ('WALK_IN', 'PHONE', 'ONLINE', 'WHATSAPP');

CREATE TABLE "appointments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "customer_id" UUID,
    "created_by_user_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "source" "appointment_source" NOT NULL,
    "status" "appointment_status" NOT NULL DEFAULT 'BOOKED',
    "notes" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "appointments_customer_fkey" FOREIGN KEY ("customer_id")
        REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "appointments_created_by_fkey" FOREIGN KEY ("created_by_user_id")
        REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "appointments_customer_required" CHECK ("source" = 'WALK_IN' OR "customer_id" IS NOT NULL),
    CONSTRAINT "appointments_request_hash_format" CHECK ("request_hash" ~ '^[a-f0-9]{64}$')
);

CREATE TABLE "appointment_services" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "appointment_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "service_name_snapshot" VARCHAR(160) NOT NULL,
    "quoted_price" DECIMAL(14,2),
    "blocking" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "appointment_services_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "appointment_services_appointment_fkey" FOREIGN KEY ("appointment_id")
        REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "appointment_services_service_fkey" FOREIGN KEY ("service_id")
        REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "appointment_services_staff_fkey" FOREIGN KEY ("staff_id")
        REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "appointment_services_valid_duration" CHECK (
        isfinite("starts_at") AND isfinite("ends_at") AND "duration_minutes" > 0
        AND "ends_at" = "starts_at" + "duration_minutes" * INTERVAL '1 minute'
    ),
    CONSTRAINT "appointment_services_quoted_price_range" CHECK ("quoted_price" BETWEEN 0 AND 999999999999.99),
    CONSTRAINT "appointment_services_no_overlap" EXCLUDE USING gist (
        "staff_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&
    ) WHERE ("blocking")
);

CREATE UNIQUE INDEX "appointments_actor_request_key" ON "appointments"("created_by_user_id", "request_id");
CREATE INDEX "appointments_customer_idx" ON "appointments"("customer_id");
CREATE INDEX "appointment_services_appointment_idx" ON "appointment_services"("appointment_id");
CREATE INDEX "appointment_services_staff_start_idx" ON "appointment_services"("staff_id", "starts_at");
CREATE INDEX "appointment_services_service_idx" ON "appointment_services"("service_id");

COMMIT;
