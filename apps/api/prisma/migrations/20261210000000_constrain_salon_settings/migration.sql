BEGIN;

LOCK TABLE "salon_settings" IN ACCESS EXCLUSIVE MODE;

-- Fail explicitly if narrowing a column would discard existing characters.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM "salon_settings"
        WHERE char_length("businessName") > 200
           OR char_length("primaryColor") > 7
           OR char_length("secondaryColor") > 7
           OR char_length("address") > 500
           OR char_length("phone") > 32
           OR char_length("brNumber") > 100
           OR char_length("currency") > 3
           OR char_length("timezone") > 64
    ) THEN
        RAISE EXCEPTION 'Existing salon settings exceed the approved field lengths';
    END IF;
END;
$$;

-- Legacy timestamps follow the UTC database convention.
ALTER TABLE "salon_settings" ALTER COLUMN "createdAt" DROP DEFAULT;

ALTER TABLE "salon_settings"
    ALTER COLUMN "businessName" TYPE VARCHAR(200),
    ALTER COLUMN "primaryColor" TYPE VARCHAR(7),
    ALTER COLUMN "secondaryColor" TYPE VARCHAR(7),
    ALTER COLUMN "address" TYPE VARCHAR(500),
    ALTER COLUMN "phone" TYPE VARCHAR(32),
    ALTER COLUMN "brNumber" TYPE VARCHAR(100),
    ALTER COLUMN "currency" TYPE VARCHAR(3),
    ALTER COLUMN "timezone" TYPE VARCHAR(64),
    ALTER COLUMN "createdAt" TYPE TIMESTAMPTZ(3) USING ("createdAt" AT TIME ZONE 'UTC'),
    ALTER COLUMN "updatedAt" TYPE TIMESTAMPTZ(3) USING ("updatedAt" AT TIME ZONE 'UTC'),
    ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP,
    ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP,
    ADD CONSTRAINT "salon_settings_business_name_nonblank" CHECK ("businessName" ~ '[^[:space:]]'),
    ADD CONSTRAINT "salon_settings_primary_color_hex" CHECK ("primaryColor" ~ '^#[0-9A-Fa-f]{6}$'),
    ADD CONSTRAINT "salon_settings_secondary_color_hex" CHECK ("secondaryColor" ~ '^#[0-9A-Fa-f]{6}$'),
    ADD CONSTRAINT "salon_settings_currency_lkr" CHECK ("currency" = 'LKR'),
    ADD CONSTRAINT "salon_settings_timezone_colombo" CHECK ("timezone" = 'Asia/Colombo');

COMMIT;
