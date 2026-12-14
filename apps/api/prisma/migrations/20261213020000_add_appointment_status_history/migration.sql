BEGIN;

CREATE TABLE "appointment_status_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "appointment_id" UUID NOT NULL,
    "from_status" "appointment_status",
    "to_status" "appointment_status" NOT NULL,
    "changed_by_user_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" VARCHAR(300),

    CONSTRAINT "appointment_status_history_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "appointment_status_history_appointment_fkey" FOREIGN KEY ("appointment_id")
        REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "appointment_status_history_actor_fkey" FOREIGN KEY ("changed_by_user_id")
        REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "appointment_status_history_transition" CHECK (
        CASE WHEN "from_status" IS NULL THEN "to_status" = 'BOOKED'
        ELSE ("from_status", "to_status") IN (
            ('BOOKED', 'ARRIVED'), ('ARRIVED', 'IN_SERVICE'), ('IN_SERVICE', 'COMPLETED'),
            ('BOOKED', 'CANCELLED'), ('ARRIVED', 'CANCELLED')
        ) END
    ),
    CONSTRAINT "appointment_status_history_reason" CHECK (
        CASE WHEN "to_status" = 'CANCELLED' THEN "reason" IS NOT NULL AND btrim("reason") <> ''
        ELSE "reason" IS NULL END
    )
);

CREATE UNIQUE INDEX "appointment_status_history_status_key"
    ON "appointment_status_history" ("appointment_id", "to_status");
CREATE INDEX "appointment_services_calendar_idx" ON "appointment_services" ("starts_at", "id");

INSERT INTO "appointment_status_history" ("appointment_id", "to_status", "changed_by_user_id", "occurred_at")
SELECT "id", 'BOOKED', "created_by_user_id", "created_at" FROM "appointments";

COMMIT;
