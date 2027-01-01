CREATE TABLE payroll_drafts (
 id uuid PRIMARY KEY,
 staff_id uuid NOT NULL REFERENCES staff(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 period text NOT NULL CHECK(period ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
 revision integer NOT NULL CHECK(revision>0), digest text NOT NULL, snapshot jsonb NOT NULL,
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(staff_id,period,revision)
);
CREATE TRIGGER protect_payroll_draft BEFORE UPDATE OR DELETE ON payroll_drafts FOR EACH ROW EXECUTE FUNCTION immutable_finance();
