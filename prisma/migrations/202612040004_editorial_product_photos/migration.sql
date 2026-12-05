UPDATE "Product"
SET "photo" = replace("photo", '.webp', '-editorial.webp')
WHERE "photo" IN (
    '/products/bageta.webp',
    '/products/croissant.webp',
    '/products/houska.webp',
    '/products/kolac.webp',
    '/products/kvaskovy-chleb.webp',
    '/products/rohlik.webp',
    '/products/spaldovy-chleb.webp',
    '/products/zitny-chleb.webp'
);
