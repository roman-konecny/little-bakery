ALTER TABLE "BakerySettings"
    ADD COLUMN "loyaltyEnabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ReservationItem"
    ADD COLUMN "freeQuantity" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "loyaltyEligible" BOOLEAN NOT NULL DEFAULT false,
    ADD CONSTRAINT "ReservationItem_loyalty_reward_check"
        CHECK ("freeQuantity" BETWEEN 0 AND 1 AND "freeQuantity" <= "quantity" AND
               ("freeQuantity" = 0 OR ("loyaltyEligible" AND "unitPrice" > 0)));

CREATE UNIQUE INDEX "ReservationItem_one_loyalty_reward"
    ON "ReservationItem"("reservationId") WHERE "freeQuantity" > 0;
