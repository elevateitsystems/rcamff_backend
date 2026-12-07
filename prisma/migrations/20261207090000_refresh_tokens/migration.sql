-- Sessions now back JWT sign-ins: token_hash holds the current refresh token,
-- prev_token_hash the one it replaced (reuse = theft, the session is revoked).
ALTER TABLE "sessions" ADD COLUMN "prev_token_hash" CHAR(64),
ADD COLUMN "rotated_at" TIMESTAMP(3);

CREATE UNIQUE INDEX "sessions_prev_token_hash_key" ON "sessions"("prev_token_hash");

-- Cookie sessions from before this change can no longer be used.
UPDATE "sessions" SET "revoked_at" = NOW() WHERE "revoked_at" IS NULL;
