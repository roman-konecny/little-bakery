import { db } from "./db";
import { DomainError } from "./domain";
import { sign } from "./security";

export function clientKey(headers: Pick<Headers, "get">) {
  const trusted = process.env.TRUSTED_CLIENT_IP_HEADER;
  return trusted ? headers.get(trusted)?.slice(0, 96) || "unknown" : "shared";
}

export async function limit(bucket: string, key: string, max: number, seconds: number) {
  const hash = sign("rate-limit", bucket + ":" + key);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" ("key", "count", "expiresAt")
    VALUES (${hash}, 1, now() + ${seconds} * interval '1 second')
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."expiresAt" <= now() THEN 1 ELSE "RateLimit"."count" + 1 END,
      "expiresAt" = CASE WHEN "RateLimit"."expiresAt" <= now() THEN EXCLUDED."expiresAt" ELSE "RateLimit"."expiresAt" END
    RETURNING "count"`;
  if (rows[0].count > max) throw new DomainError("rate_limit");
}
