BEGIN;

CREATE TABLE "business_hours" (
    "weekday" SMALLINT NOT NULL,
    "opens_minute" SMALLINT,
    "closes_minute" SMALLINT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_hours_pkey" PRIMARY KEY ("weekday"),
    CONSTRAINT "business_hours_weekday_range" CHECK ("weekday" BETWEEN 1 AND 7),
    CONSTRAINT "business_hours_valid_interval" CHECK (
        ("opens_minute" IS NULL AND "closes_minute" IS NULL)
        OR (
            "opens_minute" IS NOT NULL AND "closes_minute" IS NOT NULL
            AND "opens_minute" >= 0 AND "closes_minute" <= 1440
            AND "opens_minute" < "closes_minute"
        )
    )
);

COMMIT;
