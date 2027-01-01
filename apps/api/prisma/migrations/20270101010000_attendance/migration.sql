CREATE TABLE attendance_events (
 id uuid PRIMARY KEY, staff_id uuid NOT NULL REFERENCES staff(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 revision integer NOT NULL CHECK (revision > 0), day date NOT NULL,
 kind text NOT NULL, start timestamptz(3), "end" timestamptz(3), digest text NOT NULL,
 CHECK ((kind IN ('WORK','HALF') AND start IS NOT NULL AND "end" IS NOT NULL AND "end">start)
 OR (kind='OPEN' AND start IS NOT NULL AND "end" IS NULL)
 OR (kind IN ('CLEAR','LEAVE','CLOSED') AND start IS NULL AND "end" IS NULL)),
 CHECK ((start AT TIME ZONE 'Asia/Colombo')::date=day AND ("end" AT TIME ZONE 'Asia/Colombo')::date=day)
);
CREATE UNIQUE INDEX attendance_events_staff_id_revision_key ON attendance_events(staff_id,revision);
CREATE INDEX attendance_events_staff_id_day_idx ON attendance_events(staff_id,day);
CREATE TRIGGER protect_attendance BEFORE UPDATE OR DELETE ON attendance_events FOR EACH ROW EXECUTE FUNCTION immutable_finance();
