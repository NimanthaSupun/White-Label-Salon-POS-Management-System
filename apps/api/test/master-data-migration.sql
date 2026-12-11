-- Run with psql -X -f on a migrated, disposable salon_master_data_test database.
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
    IF current_database() <> 'salon_master_data_test' THEN
        RAISE EXCEPTION 'Expected a disposable salon_master_data_test database';
    END IF;
END;
$$;

INSERT INTO "users" ("id", "email", "passwordHash", "role")
VALUES ('00000000-0000-4000-8000-000000000001', 'stylist@example.test', 'test-hash-fixture', 'STYLIST');

INSERT INTO "staff_grades" ("id", "name")
VALUES ('00000000-0000-4000-8000-000000000002', 'Senior Stylist');

INSERT INTO "staff" ("employee_code", "display_name", "user_id", "grade_id", "hired_on")
VALUES (
    'S-001', 'Linked Stylist',
    '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', DATE '2026-12-10'
);
INSERT INTO "staff" ("employee_code", "display_name")
VALUES ('S-002', 'Unlinked Stylist'), ('S-003', 'Unlinked Assistant');

INSERT INTO "customers" ("display_name") VALUES ('Walk-In Profile');
INSERT INTO "customers" ("display_name", "phone", "normalized_phone")
VALUES ('Shared Name', '077 123 4567', '+94771234567'), ('Shared Name', '+94 77 123 4567', '+94771234567');

DO $$
DECLARE
    test_case record;
    rejected_constraint text;
BEGIN
    FOR test_case IN SELECT * FROM (VALUES
        ($sql$INSERT INTO "staff_grades" ("name") VALUES ('  senior stylist ')$sql$,
            '23505', 'staff_grade_name_unique'),
        ($sql$INSERT INTO "staff_grades" ("name") VALUES (E' \t\n')$sql$,
            '23514', 'staff_grades_name_nonblank'),
        ($sql$INSERT INTO "staff" ("employee_code", "display_name") VALUES (' s-001 ', 'Duplicate')$sql$,
            '23505', 'staff_employee_code_unique'),
        ($sql$INSERT INTO "staff" ("employee_code", "display_name", "user_id") VALUES ('S-004', 'Duplicate Link', '00000000-0000-4000-8000-000000000001')$sql$,
            '23505', 'staff_user_id_key'),
        ($sql$INSERT INTO "staff" ("employee_code", "display_name", "grade_id") VALUES ('S-004', 'Missing Grade', '00000000-0000-4000-8000-000000000003')$sql$,
            '23503', 'staff_grade_id_fkey'),
        ($sql$DELETE FROM "staff_grades" WHERE "name" = 'Senior Stylist'$sql$,
            '23503', 'staff_grade_id_fkey'),
        ($sql$DELETE FROM "users" WHERE "email" = 'stylist@example.test'$sql$,
            '23503', 'staff_user_id_fkey'),
        ($sql$INSERT INTO "customers" ("display_name") VALUES ('   ')$sql$,
            '23514', 'customers_display_name_nonblank'),
        ($sql$INSERT INTO "customers" ("display_name", "phone") VALUES ('Missing Normalization', '077 123 4567')$sql$,
            '23514', 'customers_phone_pair'),
        ($sql$INSERT INTO "customers" ("display_name", "normalized_phone") VALUES ('Missing Display Phone', '+94771234567')$sql$,
            '23514', 'customers_phone_pair'),
        ($sql$INSERT INTO "customers" ("display_name", "phone", "normalized_phone") VALUES ('Invalid Normalization', '077 123 4567', '+94-77-1234567')$sql$,
            '23514', 'customers_normalized_phone_format')
    ) AS cases(statement, expected_state, expected_constraint) LOOP
        BEGIN
            EXECUTE test_case.statement;
            RAISE EXCEPTION 'Expected SQLSTATE % for %', test_case.expected_state, test_case.statement;
        EXCEPTION WHEN unique_violation OR foreign_key_violation OR check_violation THEN
            GET STACKED DIAGNOSTICS rejected_constraint = CONSTRAINT_NAME;
            IF SQLSTATE <> test_case.expected_state OR rejected_constraint <> test_case.expected_constraint THEN
                RAISE;
            END IF;
        END;
    END LOOP;

    IF (SELECT count(*) FROM "customers" WHERE "normalized_phone" = '+94771234567') <> 2
        OR (SELECT count(*) FROM "staff" WHERE "user_id" IS NULL AND NOT "can_take_bookings") <> 2
    THEN
        RAISE EXCEPTION 'Staff login optionality, booking defaults, or shared customer contacts changed';
    END IF;
END;
$$;

ROLLBACK;
