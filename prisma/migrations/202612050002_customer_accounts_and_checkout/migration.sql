ALTER TYPE "ReservationStatus" ADD VALUE 'PENDING_PAYMENT';
CREATE TYPE "CheckoutPaymentStatus" AS ENUM ('PENDING', 'PAID', 'REFUND_PENDING', 'REFUNDED');

ALTER TABLE "BakerySettings"
    ADD COLUMN "customerAccountsEnabled" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "stripePaymentsEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "Customer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL UNIQUE,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL
);
ALTER TABLE "Reservation" ADD COLUMN "customerId" TEXT REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Reservation_customerId_pickupDate_idx" ON "Reservation"("customerId", "pickupDate");

CREATE TABLE "CheckoutPayment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reservationId" TEXT NOT NULL UNIQUE REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "amount" INTEGER NOT NULL CHECK ("amount" > 0),
    "status" "CheckoutPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "sessionId" TEXT UNIQUE,
    "intentId" TEXT UNIQUE,
    "refundId" TEXT
);
CREATE INDEX "CheckoutPayment_status_expiresAt_idx" ON "CheckoutPayment"("status", "expiresAt");
