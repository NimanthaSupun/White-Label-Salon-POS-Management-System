BEGIN;

CREATE TABLE "staff_services" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "staff_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_services_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_services_staff_id_fkey" FOREIGN KEY ("staff_id")
        REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "staff_services_service_id_fkey" FOREIGN KEY ("service_id")
        REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "staff_services_staff_service_key" ON "staff_services"("staff_id", "service_id");
CREATE INDEX "staff_services_service_active_idx" ON "staff_services"("service_id", "active");

COMMIT;
