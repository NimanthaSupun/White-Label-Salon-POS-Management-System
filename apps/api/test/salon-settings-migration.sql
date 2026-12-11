-- Run with psql -X -f against a fresh, disposable salon_settings_test database.
\set ON_ERROR_STOP on

DO $$
BEGIN
    IF current_database() <> 'salon_settings_test'
        OR to_regclass('public.salon_settings') IS NOT NULL
        OR to_regclass('public._prisma_migrations') IS NOT NULL
    THEN
        RAISE EXCEPTION 'Expected a fresh, disposable salon_settings_test database';
    END IF;
END;
$$;

\ir ../prisma/migrations/20261209000000_init_salon_settings/migration.sql

INSERT INTO "salon_settings" ("businessName", "phone", "brNumber", "createdAt", "updatedAt")
VALUES ('Legacy Test Salon', '0112345678', 'BR-0001', '2026-12-09 11:12:13.123', '2026-12-09 14:15:16.456');

SET TIME ZONE 'Asia/Colombo';
\ir ../prisma/migrations/20261210000000_constrain_salon_settings/migration.sql
\ir ../prisma/dev-seed.sql

DO $$
DECLARE
    attempt record;
    rejected_constraint text;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "salon_settings"
        WHERE "id" = 'default'
          AND "businessName" = 'Legacy Test Salon'
          AND "phone" = '0112345678'
          AND "brNumber" = 'BR-0001'
          AND "createdAt" = TIMESTAMPTZ '2026-12-09 11:12:13.123+00'
          AND "updatedAt" = TIMESTAMPTZ '2026-12-09 14:15:16.456+00'
    ) THEN
        RAISE EXCEPTION 'The migration or seed changed existing settings';
    END IF;

    FOR attempt IN SELECT * FROM (VALUES
        ($sql$INSERT INTO "salon_settings" ("businessName") VALUES ('Duplicate')$sql$,
            '23505', 'salon_settings_pkey'),
        ($sql$INSERT INTO "salon_settings" ("id", "businessName") VALUES ('other', 'Other')$sql$,
            '23514', 'salon_settings_singleton'),
        ($sql$UPDATE "salon_settings" SET "businessName" = E' \t\n'$sql$,
            '23514', 'salon_settings_business_name_nonblank'),
        ($sql$UPDATE "salon_settings" SET "primaryColor" = '#NNNNNN'$sql$,
            '23514', 'salon_settings_primary_color_hex'),
        ($sql$UPDATE "salon_settings" SET "secondaryColor" = '#123'$sql$,
            '23514', 'salon_settings_secondary_color_hex'),
        ($sql$UPDATE "salon_settings" SET "currency" = 'USD'$sql$,
            '23514', 'salon_settings_currency_lkr'),
        ($sql$UPDATE "salon_settings" SET "timezone" = 'UTC'$sql$,
            '23514', 'salon_settings_timezone_colombo'),
        ($sql$UPDATE "salon_settings" SET "businessName" = repeat('A', 201)$sql$,
            '22001', '')
    ) AS cases(statement, expected_state, expected_constraint) LOOP
        BEGIN
            EXECUTE attempt.statement;
            RAISE EXCEPTION 'Expected SQLSTATE % for %', attempt.expected_state, attempt.statement;
        EXCEPTION WHEN unique_violation OR check_violation OR string_data_right_truncation THEN
            GET STACKED DIAGNOSTICS rejected_constraint = CONSTRAINT_NAME;
            IF SQLSTATE <> attempt.expected_state OR rejected_constraint <> attempt.expected_constraint THEN
                RAISE;
            END IF;
        END;
    END LOOP;
END;
$$;

DELETE FROM "salon_settings";
INSERT INTO "salon_settings" ("businessName") VALUES ('Fresh Test Salon');

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "salon_settings"
        WHERE "id" = 'default'
          AND "primaryColor" = '#2563EB'
          AND "secondaryColor" = '#64748B'
          AND "currency" = 'LKR'
          AND "timezone" = 'Asia/Colombo'
          AND "createdAt" = "updatedAt"
          AND pg_typeof("createdAt") = 'timestamptz'::regtype
          AND pg_typeof("updatedAt") = 'timestamptz'::regtype
    ) THEN
        RAISE EXCEPTION 'Fresh settings have incorrect defaults or timestamp types';
    END IF;
END;
$$;
