BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep only the current, re-encoded receipt logo and browser icon.
ALTER TABLE "salon_settings"
  ADD COLUMN "logoPng" BYTEA,
  ADD COLUMN "faviconPng" BYTEA,
  ADD CONSTRAINT "salon_logo_size" CHECK (octet_length("logoPng") BETWEEN 1 AND 1048576),
  ADD CONSTRAINT "salon_favicon_size" CHECK (octet_length("faviconPng") BETWEEN 1 AND 65536);
COMMIT;
