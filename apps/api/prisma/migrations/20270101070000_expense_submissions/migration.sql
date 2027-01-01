BEGIN;
ALTER TABLE users ADD COLUMN expense_entry boolean NOT NULL DEFAULT false;
ALTER TABLE expenses ADD COLUMN submitted boolean NOT NULL DEFAULT false;
CREATE TABLE expense_rejections (
 expense_id uuid PRIMARY KEY REFERENCES expenses(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 actor_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 3 AND 250),
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER protect_expense_rejection BEFORE UPDATE OR DELETE ON expense_rejections FOR EACH ROW EXECUTE FUNCTION immutable_finance();
CREATE FUNCTION check_expense_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='expense_rejections' THEN
  PERFORM 1 FROM expenses WHERE id=NEW.expense_id AND submitted AND posted_at IS NULL AND creator_id<>NEW.actor_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Expense not pending'; END IF;
 ELSIF OLD.submitted AND (NEW.posted_at IS NULL OR NEW.creator_id=NEW.poster_id OR EXISTS(SELECT FROM expense_rejections WHERE expense_id=OLD.id)
 OR ROW(NEW.id,NEW.creator_id,NEW.category_id,NEW.description,NEW.reference,NEW.amount,NEW.method,NEW.paid_on,NEW.submitted)
 IS DISTINCT FROM ROW(OLD.id,OLD.creator_id,OLD.category_id,OLD.description,OLD.reference,OLD.amount,OLD.method,OLD.paid_on,OLD.submitted)) THEN
   RAISE EXCEPTION 'Submission is locked';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_rejection BEFORE INSERT ON expense_rejections FOR EACH ROW EXECUTE FUNCTION check_expense_review();
CREATE TRIGGER check_submission BEFORE UPDATE ON expenses FOR EACH ROW EXECUTE FUNCTION check_expense_review();
COMMIT;
