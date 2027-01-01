CREATE TABLE staff_debt_entries (
 id uuid PRIMARY KEY,
 staff_id uuid NOT NULL REFERENCES staff(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 debt_id uuid REFERENCES staff_debt_entries(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 kind text NOT NULL, amount numeric(14,2) NOT NULL CHECK (amount>0),
 day date NOT NULL, period text CHECK(period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 months integer, reference text NOT NULL UNIQUE, digest text NOT NULL,
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(debt_id,period),
 CHECK ((kind IN ('ADVANCE','LOAN') AND debt_id IS NULL AND period IS NOT NULL AND months IS NOT NULL AND months BETWEEN 1 AND 120 AND (kind='LOAN' OR months=1))
 OR (kind IN ('REPAY','PAYROLL') AND debt_id IS NOT NULL AND months IS NULL AND (kind='PAYROLL')=(period IS NOT NULL)))
);
CREATE INDEX staff_debt_entries_staff_id_day_idx ON staff_debt_entries(staff_id,day);
CREATE TRIGGER protect_staff_debt BEFORE UPDATE OR DELETE ON staff_debt_entries FOR EACH ROW EXECUTE FUNCTION immutable_finance();
