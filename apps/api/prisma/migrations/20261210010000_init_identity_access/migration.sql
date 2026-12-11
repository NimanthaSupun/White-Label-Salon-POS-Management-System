BEGIN;

CREATE TYPE "salon_role" AS ENUM ('OWNER', 'MANAGER', 'RECEPTIONIST', 'STYLIST');

CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" VARCHAR(254) NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "salon_role" NOT NULL,
    "disabledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "users_email_normalized" CHECK (
        "email" <> '' AND "email" = lower("email") AND "email" !~ '[[:space:]]'
    ),
    CONSTRAINT "users_password_hash_nonblank" CHECK ("passwordHash" ~ '[^[:space:]]')
);

CREATE TABLE "sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "tokenHash" BYTEA NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sessions_token_hash_length" CHECK (octet_length("tokenHash") = 32),
    CONSTRAINT "sessions_expiry_after_creation" CHECK ("expiresAt" > "createdAt"),
    CONSTRAINT "sessions_revocation_after_creation" CHECK ("revokedAt" >= "createdAt"),
    CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "audit_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorUserId" UUID,
    "systemSource" VARCHAR(100),
    "action" VARCHAR(100) NOT NULL,
    "targetType" VARCHAR(80),
    "targetId" TEXT,
    "reason" TEXT,
    "changes" JSONB,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "audit_events_actor_required" CHECK (
        ("actorUserId" IS NOT NULL) <> ("systemSource" IS NOT NULL)
    ),
    CONSTRAINT "audit_events_system_source_nonblank" CHECK ("systemSource" ~ '[^[:space:]]'),
    CONSTRAINT "audit_events_action_nonblank" CHECK ("action" ~ '[^[:space:]]'),
    CONSTRAINT "audit_events_target_pair" CHECK (
        ("targetType" IS NULL) = ("targetId" IS NULL)
        AND ("targetType" IS NULL OR "targetType" ~ '[^[:space:]]')
        AND ("targetId" IS NULL OR "targetId" ~ '[^[:space:]]')
    ),
    CONSTRAINT "audit_events_changes_object" CHECK (jsonb_typeof("changes") = 'object'),
    CONSTRAINT "audit_events_actorUserId_fkey" FOREIGN KEY ("actorUserId")
        REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE UNIQUE INDEX "sessions_tokenHash_key" ON "sessions"("tokenHash");
CREATE INDEX "sessions_userId_revokedAt_idx" ON "sessions"("userId", "revokedAt");
CREATE INDEX "sessions_expiresAt_idx" ON "sessions"("expiresAt");
CREATE INDEX "audit_events_targetType_targetId_occurredAt_idx"
    ON "audit_events"("targetType", "targetId", "occurredAt");
CREATE INDEX "audit_events_actorUserId_occurredAt_idx"
    ON "audit_events"("actorUserId", "occurredAt");

CREATE FUNCTION reject_audit_event_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Audit events are append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER audit_events_append_only
    BEFORE UPDATE OR DELETE OR TRUNCATE ON "audit_events"
    FOR EACH STATEMENT
    EXECUTE FUNCTION reject_audit_event_mutation();

COMMIT;
