CREATE TABLE "DailyProduction" (
    "productId" TEXT NOT NULL,
    "pickupDate" DATE NOT NULL,
    "walkIn" INTEGER NOT NULL DEFAULT 0,
    "actualProduced" INTEGER,
    "walkInSold" INTEGER,
    "unsold" INTEGER,
    CONSTRAINT "DailyProduction_pkey" PRIMARY KEY ("productId", "pickupDate"),
    CONSTRAINT "DailyProduction_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DailyProduction_walkIn_range" CHECK ("walkIn" BETWEEN 0 AND 5000),
    CONSTRAINT "DailyProduction_close_balanced" CHECK (
        num_nonnulls("actualProduced", "walkInSold", "unsold") = 0 OR
        (num_nonnulls("actualProduced", "walkInSold", "unsold") = 3 AND
         "actualProduced" BETWEEN 0 AND 5000 AND "walkInSold" BETWEEN 0 AND 5000 AND "unsold" BETWEEN 0 AND 5000 AND
         "walkInSold" + "unsold" <= "actualProduced")
    )
);
CREATE INDEX "DailyProduction_pickupDate_idx" ON "DailyProduction"("pickupDate");

ALTER TABLE "BakerySettings"
    ADD COLUMN "recurringEnabled" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "recommendationsEnabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TYPE "ReservationSource" ADD VALUE 'RECURRING';
CREATE TYPE "RecurringStatus" AS ENUM ('ACTIVE', 'PAUSED', 'CANCELLED');

CREATE TABLE "RecurringSchedule" (
    "id" TEXT NOT NULL,
    "originReservationId" TEXT NOT NULL,
    "status" "RecurringStatus" NOT NULL DEFAULT 'ACTIVE',
    "skippedDates" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    CONSTRAINT "RecurringSchedule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RecurringSchedule_originReservationId_fkey" FOREIGN KEY ("originReservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RecurringSchedule_originReservationId_key" ON "RecurringSchedule"("originReservationId");

ALTER TABLE "Reservation" ADD COLUMN "recurringScheduleId" TEXT;
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_recurringScheduleId_fkey"
    FOREIGN KEY ("recurringScheduleId") REFERENCES "RecurringSchedule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Reservation_recurringScheduleId_pickupDate_key" ON "Reservation"("recurringScheduleId", "pickupDate");
