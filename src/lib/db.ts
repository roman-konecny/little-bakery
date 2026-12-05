import { PrismaClient } from "@prisma/client";

const scope = globalThis as typeof globalThis & { bakeryDb?: PrismaClient };
export const db = scope.bakeryDb ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") scope.bakeryDb = db;
