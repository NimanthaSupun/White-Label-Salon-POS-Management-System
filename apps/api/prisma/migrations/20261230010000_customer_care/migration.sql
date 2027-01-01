-- CreateTable
CREATE TABLE "customer_care" (
    "customer_id" UUID NOT NULL,
    "birth_date" DATE,
    "allergies" VARCHAR(1000),
    "skin_notes" VARCHAR(1000),
    "consent_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customer_care_pkey" PRIMARY KEY ("customer_id")
);

-- CreateTable
CREATE TABLE "treatment_records" (
    "line_id" UUID NOT NULL,
    "formula" VARCHAR(1000),
    "colour_code" VARCHAR(100),
    "notes" VARCHAR(1500),
    "consent_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "treatment_records_pkey" PRIMARY KEY ("line_id")
);

-- AddForeignKey
ALTER TABLE "customer_care" ADD CONSTRAINT "customer_care_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "treatment_records" ADD CONSTRAINT "treatment_records_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "appointment_services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

