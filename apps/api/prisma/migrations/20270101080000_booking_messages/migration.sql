BEGIN;
ALTER TABLE customers ADD COLUMN message_channel text CHECK(message_channel IN ('SMS','WHATSAPP')),
 ADD COLUMN message_revision integer NOT NULL DEFAULT 0;
CREATE TABLE messaging_settings (
 id integer PRIMARY KEY DEFAULT 1 CHECK(id=1),
 enabled boolean NOT NULL DEFAULT false,revision integer NOT NULL DEFAULT 0,
 templates jsonb NOT NULL DEFAULT '{}'
);
INSERT INTO messaging_settings DEFAULT VALUES;
CREATE TABLE appointment_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 version integer NOT NULL,consent integer NOT NULL,
 channel text NOT NULL CHECK(channel IN ('SMS','WHATSAPP')),
 kind text NOT NULL CHECK(kind IN ('CONFIRMATION','REMINDER','RESCHEDULED','CANCELLED')),
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SIMULATED','SKIPPED','FAILED')),
 attempts integer NOT NULL DEFAULT 0,
 starts_at timestamptz(3) NOT NULL,due timestamptz(3) NOT NULL,
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 processed_at timestamptz(3),preview text,
 UNIQUE(appointment_id,version,kind)
);
CREATE INDEX appointment_messages_status_due_idx ON appointment_messages(status,due);
CREATE FUNCTION reset_booking_consent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.normalized_phone IS DISTINCT FROM OLD.normalized_phone OR NEW.archived_at IS DISTINCT FROM OLD.archived_at THEN
  NEW.message_channel:=NULL;
  NEW.message_revision:=OLD.message_revision+1;
 END IF;
 IF NEW.message_revision<>OLD.message_revision THEN
   UPDATE appointment_messages SET status='SKIPPED',processed_at=now()
   WHERE status='PENDING' AND appointment_id IN (SELECT id FROM appointments WHERE customer_id=NEW.id);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_booking_consent BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION reset_booking_consent();

-- Defer until the appointment's service lines are present.
CREATE FUNCTION queue_booking_messages() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE first_start timestamptz; event_kind text; recipient customers%ROWTYPE; active boolean;
BEGIN
 IF TG_OP='UPDATE' AND OLD.status=NEW.status AND OLD.schedule_version=NEW.schedule_version THEN RETURN NULL; END IF;
 -- Lock consent and settings before queue rows, matching preference writers.
 SELECT * INTO recipient FROM customers WHERE id=NEW.customer_id AND archived_at IS NULL
   AND normalized_phone IS NOT NULL AND message_channel IS NOT NULL FOR SHARE;
 SELECT enabled INTO active FROM messaging_settings WHERE id=1 FOR SHARE;
 UPDATE appointment_messages SET status='SKIPPED',processed_at=now()
 WHERE appointment_id=NEW.id AND status='PENDING';
 IF recipient.id IS NULL OR active IS NOT TRUE OR NEW.status NOT IN ('BOOKED','CANCELLED') THEN RETURN NULL; END IF;
 SELECT min(starts_at) INTO first_start FROM appointment_services WHERE appointment_id=NEW.id;
 IF first_start IS NULL OR first_start<=now() THEN RETURN NULL; END IF;
 event_kind:=CASE WHEN NEW.status='CANCELLED' THEN 'CANCELLED' WHEN NEW.schedule_version=0 THEN 'CONFIRMATION' ELSE 'RESCHEDULED' END;
 INSERT INTO appointment_messages(appointment_id,version,consent,channel,kind,starts_at,due)
 VALUES(NEW.id,NEW.schedule_version,recipient.message_revision,recipient.message_channel,event_kind,first_start,now())
 ON CONFLICT DO NOTHING;
 IF NEW.status='BOOKED' AND first_start>now()+interval '2 hours' THEN
 INSERT INTO appointment_messages(appointment_id,version,consent,channel,kind,starts_at,due)
 VALUES(NEW.id,NEW.schedule_version,recipient.message_revision,recipient.message_channel,'REMINDER',first_start,first_start-interval '2 hours')
 ON CONFLICT DO NOTHING;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER booking_outbox AFTER INSERT OR UPDATE ON appointments
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION queue_booking_messages();
COMMIT;
