CREATE TYPE "CheckoutPaymentProvider" AS ENUM ('STRIPE', 'DEMO');
ALTER TABLE "CheckoutPayment"
    ADD COLUMN "provider" "CheckoutPaymentProvider" NOT NULL DEFAULT 'STRIPE';
