CREATE TABLE "DailyProductCapacity" (
    "productId" TEXT NOT NULL,
    "pickupDate" DATE NOT NULL,
    "capacity" INTEGER NOT NULL,
    CONSTRAINT "DailyProductCapacity_pkey" PRIMARY KEY ("productId", "pickupDate"),
    CONSTRAINT "DailyProductCapacity_capacity_range" CHECK ("capacity" BETWEEN 0 AND 5000),
    CONSTRAINT "DailyProductCapacity_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "DailyProductCapacity_pickupDate_idx" ON "DailyProductCapacity"("pickupDate");
