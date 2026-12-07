import { randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "./db";
import { demoProviderLabels, type DemoProvider } from "./demo-providers";
import { siteUrl } from "./seo";
import { hash, sign } from "./security";

const demoBrowserCookie = "bakery-demo-browser";
export const demoEmailSuffix = "@demo.littlebakery.example";

export function demoLoginEnabled() {
  return process.env.DEMO_SOCIAL_LOGIN === "true" && process.env.DEMO_SEED === "true" &&
    process.env.SEO_INDEXABLE !== "true";
}

function readBrowserId(cookie: string | undefined) {
  const parsed = /^([\w-]{43})\.([\w-]{43})$/.exec(cookie ?? "");
  if (!parsed) return null;
  const [, id, signature] = parsed;
  const expected = sign("demo-browser-cookie", id);
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? id : null;
}

export async function demoCustomer(provider: DemoProvider) {
  const cookieStore = await cookies();
  let browserId = readBrowserId(cookieStore.get(demoBrowserCookie)?.value);
  if (!browserId) {
    browserId = randomBytes(32).toString("base64url");
    cookieStore.set(demoBrowserCookie, browserId + "." + sign("demo-browser-cookie", browserId), {
      httpOnly: true, secure: siteUrl.protocol === "https:", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30,
    });
  }
  const demoIdentity = sign("demo-customer", provider + ":" + browserId);
  const email = provider + "." + hash(demoIdentity).slice(0, 32) + demoEmailSuffix;
  const name = "Ukázkový zákazník · " + demoProviderLabels[provider];
  return db.customer.upsert({
    where: { demoIdentity }, update: { name },
    create: { demoIdentity, email, name },
    select: { id: true, email: true, name: true },
  });
}
