CREATE TABLE payroll_events (
 id uuid PRIMARY KEY, draft_id uuid NOT NULL REFERENCES payroll_drafts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 kind text NOT NULL CHECK (kind IN ('APPROVED','PAID','REVERSED')),
 reference text UNIQUE, reason text, digest text NOT NULL,
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK ((kind='PAID')=(reference IS NOT NULL)),
 CHECK ((kind='REVERSED')=(reason IS NOT NULL)),
 UNIQUE(draft_id,kind)
);
CREATE TABLE payroll_allocations (
 draft_id uuid NOT NULL REFERENCES payroll_drafts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 debt_id uuid NOT NULL REFERENCES staff_debt_entries(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 amount numeric(14,2) NOT NULL CHECK(amount>0), day date NOT NULL,
 PRIMARY KEY(draft_id,debt_id)
);
CREATE INDEX payroll_allocations_debt_id_idx ON payroll_allocations(debt_id);
CREATE TRIGGER protect_payroll_event BEFORE UPDATE OR DELETE ON payroll_events FOR EACH ROW EXECUTE FUNCTION immutable_finance();
CREATE TRIGGER protect_payroll_allocation BEFORE UPDATE OR DELETE ON payroll_allocations FOR EACH ROW EXECUTE FUNCTION immutable_finance();
