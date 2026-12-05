import { Prisma } from "@prisma/client";
import { db } from "./db";
import { DomainError } from "./domain";
import { log, span } from "./observability";

export async function transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await span("db.transaction", () => db.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 5000,
      }));
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !["P2034", "P2002"].includes(error.code)) throw error;
      log("db.transaction_conflict", { error_code: error.code, count: attempt + 1 });
      if (attempt === 3) throw new DomainError("conflict");
      await new Promise(resolve => setTimeout(resolve, 10 + Math.random() * 25 * (attempt + 1)));
    }
  }
  throw new DomainError("conflict");
}
