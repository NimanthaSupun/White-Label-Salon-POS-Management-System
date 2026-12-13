BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Bound the range by actual occurrences of the selected ISO weekday.
CREATE FUNCTION staff_schedule_dates(day_number smallint, from_date date, to_date date)
RETURNS daterange
LANGUAGE SQL IMMUTABLE PARALLEL SAFE
AS $$
    WITH bounds AS (
        SELECT
            from_date + ((day_number - EXTRACT(ISODOW FROM from_date)::int + 7) % 7) AS first_day,
            to_date - ((EXTRACT(ISODOW FROM to_date)::int - day_number + 7) % 7) AS last_day
    )
    SELECT CASE
        WHEN last_day < first_day THEN 'empty'::daterange
        ELSE daterange(first_day, last_day, '[]')
    END
    FROM bounds;
$$;

CREATE TABLE "staff_schedules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "staff_id" UUID NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "start_minute" SMALLINT NOT NULL,
    "end_minute" SMALLINT NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_schedules_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_schedules_staff_id_fkey" FOREIGN KEY ("staff_id")
        REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "staff_schedules_weekday_range" CHECK ("weekday" BETWEEN 1 AND 7),
    CONSTRAINT "staff_schedules_valid_hours" CHECK (
        "start_minute" >= 0 AND "end_minute" <= 1440 AND "start_minute" < "end_minute"
    ),
    CONSTRAINT "staff_schedules_valid_dates" CHECK (
        isfinite("effective_from") AND
        ("effective_to" IS NULL OR (isfinite("effective_to") AND "effective_from" <= "effective_to"))
    ),
    CONSTRAINT "staff_schedules_has_occurrence" CHECK (
        NOT isempty(staff_schedule_dates("weekday", "effective_from", "effective_to"))
    ),
    CONSTRAINT "staff_schedules_no_overlap" EXCLUDE USING gist (
        "staff_id" WITH =,
        "weekday" WITH =,
        int4range("start_minute", "end_minute", '[)') WITH &&,
        staff_schedule_dates("weekday", "effective_from", "effective_to") WITH &&
    ) WHERE ("cancelled_at" IS NULL)
);

CREATE INDEX "staff_schedules_staff_weekday_from_idx" ON "staff_schedules"("staff_id", "weekday", "effective_from");

COMMIT;
