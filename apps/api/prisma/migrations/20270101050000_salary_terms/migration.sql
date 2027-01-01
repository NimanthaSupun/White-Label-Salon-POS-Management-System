CREATE TABLE salary_terms (
 id uuid PRIMARY KEY, staff_id uuid NOT NULL REFERENCES staff(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 period text NOT NULL CHECK(period ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
 revision integer NOT NULL CHECK(revision>0), basic numeric(14,2) NOT NULL CHECK(basic>=0),
 allowances numeric(14,2) NOT NULL CHECK(allowances>=0), digest text NOT NULL,
 UNIQUE(staff_id,period,revision)
);
CREATE TRIGGER protect_salary_term BEFORE UPDATE OR DELETE ON salary_terms FOR EACH ROW EXECUTE FUNCTION immutable_finance();
