-- Run with psql -X -f on a migrated, disposable salon_identity_test database.
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
    IF current_database() <> 'salon_identity_test' THEN
        RAISE EXCEPTION 'Expected a disposable salon_identity_test database';
    END IF;
END;
$$;

INSERT INTO "users" ("id", "email", "passwordHash", "role")
VALUES ('00000000-0000-4000-8000-000000000001', 'owner@example.test', 'test-hash-fixture', 'OWNER');
INSERT INTO "sessions" ("userId", "tokenHash", "expiresAt")
VALUES ('00000000-0000-4000-8000-000000000001', decode(repeat('ab', 32), 'hex'), CURRENT_TIMESTAMP + interval '1 hour');
INSERT INTO "audit_events" ("systemSource", "action")
VALUES ('bootstrap', 'user.created');
INSERT INTO "audit_events" ("actorUserId", "action", "targetType", "targetId", "changes")
VALUES ('00000000-0000-4000-8000-000000000001', 'settings.updated', 'SalonSettings', 'default', '{"businessName":"Test Salon"}');

DO $$
DECLARE
    test_case record;
    rejected_constraint text;
BEGIN
    FOR test_case IN SELECT * FROM (VALUES
        ($sql$INSERT INTO "users" ("email", "passwordHash", "role") VALUES ('owner@example.test', 'test-hash-fixture', 'OWNER')$sql$,
            '23505', 'users_email_key'),
        ($sql$INSERT INTO "users" ("email", "passwordHash", "role") VALUES ('Owner@example.test', 'test-hash-fixture', 'OWNER')$sql$,
            '23514', 'users_email_normalized'),
        ($sql$INSERT INTO "users" ("email", "passwordHash", "role") VALUES ('stylist@example.test', 'test-hash-fixture', 'STYLIST_ADMIN')$sql$,
            '22P02', ''),
        ($sql$INSERT INTO "sessions" ("userId", "tokenHash", "expiresAt") VALUES ('00000000-0000-4000-8000-000000000001', decode(repeat('ab', 32), 'hex'), CURRENT_TIMESTAMP + interval '1 hour')$sql$,
            '23505', 'sessions_tokenHash_key'),
        ($sql$INSERT INTO "sessions" ("userId", "tokenHash", "expiresAt") VALUES ('00000000-0000-4000-8000-000000000001', decode('abcd', 'hex'), CURRENT_TIMESTAMP + interval '1 hour')$sql$,
            '23514', 'sessions_token_hash_length'),
        ($sql$INSERT INTO "sessions" ("userId", "tokenHash", "expiresAt") VALUES ('00000000-0000-4000-8000-000000000001', decode(repeat('bc', 32), 'hex'), CURRENT_TIMESTAMP)$sql$,
            '23514', 'sessions_expiry_after_creation'),
        ($sql$UPDATE "sessions" SET "revokedAt" = "createdAt" - interval '1 minute'$sql$,
            '23514', 'sessions_revocation_after_creation'),
        ($sql$INSERT INTO "sessions" ("userId", "tokenHash", "expiresAt") VALUES ('00000000-0000-4000-8000-000000000002', decode(repeat('bc', 32), 'hex'), CURRENT_TIMESTAMP + interval '1 hour')$sql$,
            '23503', 'sessions_userId_fkey'),
        ($sql$INSERT INTO "audit_events" ("action") VALUES ('settings.updated')$sql$,
            '23514', 'audit_events_actor_required'),
        ($sql$INSERT INTO "audit_events" ("actorUserId", "systemSource", "action") VALUES ('00000000-0000-4000-8000-000000000001', 'bootstrap', 'settings.updated')$sql$,
            '23514', 'audit_events_actor_required'),
        ($sql$INSERT INTO "audit_events" ("systemSource", "action", "targetType") VALUES ('bootstrap', 'settings.updated', 'SalonSettings')$sql$,
            '23514', 'audit_events_target_pair'),
        ($sql$INSERT INTO "audit_events" ("systemSource", "action", "changes") VALUES ('bootstrap', 'settings.updated', '[]')$sql$,
            '23514', 'audit_events_changes_object'),
        ($sql$UPDATE "audit_events" SET "action" = 'rewritten'$sql$, '55000', ''),
        ($sql$DELETE FROM "audit_events"$sql$, '55000', ''),
        ($sql$TRUNCATE "audit_events"$sql$, '55000', ''),
        ($sql$DELETE FROM "users" WHERE "id" = '00000000-0000-4000-8000-000000000001'$sql$,
            '23503', '')
    ) AS cases(statement, expected_state, expected_constraint) LOOP
        BEGIN
            EXECUTE test_case.statement;
            RAISE EXCEPTION 'Expected SQLSTATE % for %', test_case.expected_state, test_case.statement;
        EXCEPTION WHEN OTHERS THEN
            GET STACKED DIAGNOSTICS rejected_constraint = CONSTRAINT_NAME;
            IF SQLSTATE <> test_case.expected_state
                OR (test_case.expected_constraint <> '' AND rejected_constraint <> test_case.expected_constraint)
            THEN
                RAISE;
            END IF;
        END;
    END LOOP;
END;
$$;

UPDATE "sessions" SET "revokedAt" = CURRENT_TIMESTAMP;
UPDATE "users" SET "disabledAt" = CURRENT_TIMESTAMP WHERE "email" = 'owner@example.test';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "audit_events" AS event
        JOIN "users" AS actor ON actor."id" = event."actorUserId"
        WHERE actor."disabledAt" IS NOT NULL AND event."action" = 'settings.updated'
    ) THEN
        RAISE EXCEPTION 'Disabling a user lost the audit actor reference';
    END IF;
END;
$$;

ROLLBACK;
