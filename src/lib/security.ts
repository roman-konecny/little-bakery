import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function applicationSecret() {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret || secret.length < 32 || secret === "replace-with-a-random-secret-at-least-32-characters") {
    throw new Error("Missing application secret");
  }
  return secret;
}

export function sign(scope: string, value: string) {
  return createHmac("sha256", applicationSecret()).update(scope).update("\0").update(value).digest("base64url");
}

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + scryptSync(password, salt, 64).toString("hex");
}

export function checkPassword(password: string, stored?: string) {
  const [salt, encoded] = (stored || "00000000000000000000000000000000:" + "00".repeat(64)).split(":");
  const expected = Buffer.from(encoded, "hex");
  const actual = scryptSync(password, salt, 64);
  return expected.length === actual.length && timingSafeEqual(actual, expected) && Boolean(stored);
}
