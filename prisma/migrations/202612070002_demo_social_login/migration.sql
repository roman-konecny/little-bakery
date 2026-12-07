ALTER TABLE "Customer"
    ALTER COLUMN "passwordHash" DROP NOT NULL,
    ADD COLUMN "demoIdentity" TEXT,
    ADD CONSTRAINT "Customer_one_login_method"
        CHECK (("passwordHash" IS NOT NULL) <> ("demoIdentity" IS NOT NULL));

CREATE UNIQUE INDEX "Customer_demoIdentity_key" ON "Customer"("demoIdentity");
