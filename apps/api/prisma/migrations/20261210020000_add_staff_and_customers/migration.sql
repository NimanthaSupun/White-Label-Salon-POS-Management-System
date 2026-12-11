BEGIN;

CREATE TABLE "staff_grades" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_grades_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_grades_name_nonblank" CHECK ("name" ~ '[^[:space:]]')
);

CREATE TABLE "staff" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID,
    "grade_id" UUID,
    "employee_code" VARCHAR(40) NOT NULL,
    "display_name" VARCHAR(160) NOT NULL,
    "phone" VARCHAR(32),
    "hired_on" DATE,
    "can_take_bookings" BOOLEAN NOT NULL DEFAULT false,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "staff_employee_code_nonblank" CHECK ("employee_code" ~ '[^[:space:]]'),
    CONSTRAINT "staff_display_name_nonblank" CHECK ("display_name" ~ '[^[:space:]]'),
    CONSTRAINT "staff_user_id_fkey" FOREIGN KEY ("user_id")
        REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "staff_grade_id_fkey" FOREIGN KEY ("grade_id")
        REFERENCES "staff_grades"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "customers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "display_name" VARCHAR(160) NOT NULL,
    "phone" VARCHAR(32),
    "normalized_phone" VARCHAR(24),
    "email" VARCHAR(254),
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customers_display_name_nonblank" CHECK ("display_name" ~ '[^[:space:]]'),
    CONSTRAINT "customers_normalized_phone_format" CHECK ("normalized_phone" ~ '^[+]?[0-9]+$'),
    CONSTRAINT "customers_phone_pair" CHECK (("phone" IS NULL) = ("normalized_phone" IS NULL))
);

CREATE UNIQUE INDEX "staff_grade_name_unique" ON "staff_grades"(lower(btrim("name")));
CREATE UNIQUE INDEX "staff_employee_code_unique" ON "staff"(lower(btrim("employee_code")));
CREATE UNIQUE INDEX "staff_user_id_key" ON "staff"("user_id");
CREATE INDEX "staff_grade_idx" ON "staff"("grade_id");
CREATE INDEX "customers_phone_idx" ON "customers"("normalized_phone");
CREATE INDEX "customers_name_idx" ON "customers"(lower("display_name"));

COMMIT;
