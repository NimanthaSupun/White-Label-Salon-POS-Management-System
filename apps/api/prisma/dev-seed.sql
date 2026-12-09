INSERT INTO "salon_settings" ("id", "businessName", "address", "updatedAt")
VALUES ('default', 'Royal Beauty Salon', 'Colombo', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
