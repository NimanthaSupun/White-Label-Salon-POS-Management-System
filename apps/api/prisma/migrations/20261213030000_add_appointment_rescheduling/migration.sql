BEGIN;

ALTER TABLE "appointments"
    ADD COLUMN "schedule_version" INTEGER NOT NULL DEFAULT 0,
    ADD CONSTRAINT "appointments_schedule_version_nonnegative" CHECK ("schedule_version" >= 0);

CREATE TABLE "appointment_reschedules" (
    "appointment_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "changed_by_user_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "previous_staff_id" UUID NOT NULL,
    "previous_start" TIMESTAMPTZ(3) NOT NULL,
    "previous_end" TIMESTAMPTZ(3) NOT NULL,
    "next_staff_id" UUID NOT NULL,
    "next_start" TIMESTAMPTZ(3) NOT NULL,
    "next_end" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_reschedules_pkey" PRIMARY KEY ("appointment_id", "version"),
    CONSTRAINT "appointment_reschedules_appointment_fkey" FOREIGN KEY ("appointment_id")
        REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "appointment_reschedules_actor_fkey" FOREIGN KEY ("changed_by_user_id")
        REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "appointment_reschedules_previous_staff_fkey" FOREIGN KEY ("previous_staff_id")
        REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "appointment_reschedules_next_staff_fkey" FOREIGN KEY ("next_staff_id")
        REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "appointment_reschedules_move" CHECK (
        "version" > 0
        AND isfinite("previous_start") AND isfinite("previous_end")
        AND isfinite("next_start") AND isfinite("next_end")
        AND "previous_end" > "previous_start"
        AND "next_end" - "next_start" = "previous_end" - "previous_start"
        AND ("previous_staff_id" <> "next_staff_id" OR "previous_start" <> "next_start")
    )
);

COMMIT;
