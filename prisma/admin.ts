import { z } from "zod";
import { db } from "../src/lib/db";
import { hashPassword } from "../src/lib/security";

async function provision() {
  const email = z.email().max(254).parse(process.env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase());
  const password = z.string().min(12).max(200).parse(process.env.ADMIN_BOOTSTRAP_PASSWORD);
  await db.adminUser.create({ data: { email, passwordHash: hashPassword(password) } });
  console.log("Administrator created.");
}

provision().catch(() => { console.error("Could not create administrator. Verify the environment and use an unused email address."); process.exitCode = 1; })
  .finally(() => db.$disconnect());
