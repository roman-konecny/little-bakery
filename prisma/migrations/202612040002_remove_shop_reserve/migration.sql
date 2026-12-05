BEGIN;

CREATE SCHEMA "bakery_archive";

-- Retain the former per-product defaults and dated estimates outside the app schema.
CREATE TABLE "bakery_archive"."ProductShopReserve" (
    "productId" TEXT PRIMARY KEY,
    "quantity" INTEGER NOT NULL
);
INSERT INTO "bakery_archive"."ProductShopReserve" ("productId", "quantity")
SELECT "id", "defaultWalkIn" FROM "Product";

ALTER TABLE "DailyPlanItem" SET SCHEMA "bakery_archive";

ALTER TABLE "Product" DROP CONSTRAINT "product_capacity_values";
ALTER TABLE "Product" DROP COLUMN "defaultWalkIn";
ALTER TABLE "Product" ADD CONSTRAINT "product_capacity_values" CHECK ("price" >= 0 AND "dailyCapacity" >= 0);

COMMIT;
