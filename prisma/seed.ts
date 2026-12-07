import type { ReservationSource, ReservationStatus } from "@prisma/client";
import { db } from "../src/lib/db";
import { demoAdminCredentials, publishedDemoCustomer } from "../src/lib/demo-credentials";
import { addDays, cutoffFor, dateInDb, defaultSchedule, DomainError, localDate, pickupWindows, selectableDates } from "../src/lib/domain";
import { consumesCapacity, getSettings, saveClosing, saveWalkInPlan } from "../src/lib/bakery";
import { hash, hashPassword } from "../src/lib/security";
import { transaction } from "../src/lib/transaction";

const products = [
  ["kvaskovy-chleb", "Kváskový chléb", "Křupavá kůrka a vláčná střídka. Bochník pro každý den.", "Chléb", 95, 72, "Kulatý kváskový bochník"],
  ["croissant", "Máslový croissant", "Křehké vrstvy a zlatavá kůrka. Ke kávě i na cestu.", "Sladké pečivo", 55, 60, "Dva zlatavé croissanty na talíři"],
  ["zitny-chleb", "Žitný chléb", "Tmavý bochník s hutnější střídou a výraznou chutí.", "Chléb", 110, 36, "Tmavý žitný bochník"],
  ["rohlik", "Křupavý rohlík", "Zlatavý a lehký rohlík na snídani i svačinu.", "Slané pečivo", 5, 200, "Zlatavý rohlík"],
  ["houska", "Pletená houska", "Pletená dozlatova, s měkkou střídou.", "Slané pečivo", 8, 100, "Pletená česká houska"],
  ["spaldovy-chleb", "Špaldový chléb", "Jemně oříšková chuť a pevná střídka, která dobře drží při krájení.", "Chléb", 125, 24, "Špaldový bochník"],
  ["kolac", "Koláč", "Kulatý koláč s měkkým okrajem a sladkou náplní.", "Sladké pečivo", 45, 60, "Kulaté české koláčky"],
  ["bageta", "Křupavá bageta", "Tenká, křupavá kůrka a lehká střídka.", "Slané pečivo", 35, 40, "Dozlatova upečené bagety"],
] as const;

type DemoOrder = {
  label: string;
  name: string;
  source: ReservationSource;
  status: ReservationStatus;
  items: Record<string, number>;
  slot: number;
};

const everydayOrders: DemoOrder[] = [
  { label: "window-one", name: "Anna Novotná", source: "ONLINE", status: "CONFIRMED", items: { "kvaskovy-chleb": 1, rohlik: 4, croissant: 2 }, slot: 0 },
  { label: "window-two", name: "Pavel Dvořák", source: "PHONE", status: "CONFIRMED", items: { "zitny-chleb": 1, bageta: 2 }, slot: 1 },
  { label: "ready", name: "Marie Pokorná", source: "ONLINE", status: "READY", items: { "spaldovy-chleb": 1, houska: 3, kolac: 2 }, slot: 0 },
  { label: "breakfast", name: "Tereza Svobodová", source: "ONLINE", status: "READY", items: { croissant: 2, kolac: 2 }, slot: 0 },
  { label: "bread-and-rolls", name: "Jakub Procházka", source: "PHONE", status: "CONFIRMED", items: { "kvaskovy-chleb": 2, rohlik: 6 }, slot: 0 },
  { label: "snack", name: "Eva Hájková", source: "ONLINE", status: "CONFIRMED", items: { "zitny-chleb": 1, houska: 2 }, slot: 1 },
  { label: "afternoon-pastries", name: "David Kučera", source: "ONLINE", status: "CONFIRMED", items: { kolac: 4 }, slot: 1 },
  { label: "lunch", name: "Barbora Králová", source: "ONLINE", status: "CONFIRMED", items: { "kvaskovy-chleb": 1, bageta: 1 }, slot: 1 },
  { label: "office-breakfast", name: "Snídaně pro kancelář", source: "PHONE", status: "CONFIRMED", items: { rohlik: 12, croissant: 8, "kvaskovy-chleb": 3 }, slot: 1 },
];

const speltSpecial = [
  "Petra Malá", "Jan Havel", "Hana Sedláčková", "Ondřej Němec", "Kateřina Jelínková", "Tomáš Čech",
  "Veronika Veselá", "Lukáš Šimek", "Alena Bartošová", "Michal Doležal", "Klára Soukupová", "Filip Beneš",
].map((name, index): DemoOrder => ({
  label: "spelt-special-" + (index + 1),
  name,
  source: index % 4 === 0 ? "PHONE" : "ONLINE",
  status: "CONFIRMED",
  slot: index % 2,
  items: { "spaldovy-chleb": index === 0 ? 1 : 2, ...(index % 3 === 0 ? { rohlik: 4 } : {}) },
}));

async function seed() {
  if (process.env.DEMO_SEED !== "true" || process.env.SEO_INDEXABLE === "true") {
    throw new Error("Demo seeding requires DEMO_SEED=true and indexing disabled.");
  }
  const email = process.env.DEMO_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.DEMO_ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) throw new Error("Set demo admin email and a password of at least 12 characters.");
  await db.adminUser.upsert({ where: { email }, update: {}, create: { email, passwordHash: hashPassword(password) } });
  if (demoAdminCredentials()) {
    const { email, name, password } = publishedDemoCustomer;
    await db.customer.upsert({ where: { email }, update: {}, create: { email, name, passwordHash: hashPassword(password) } });
  }
  const { week, ...defaults } = defaultSchedule;
  await db.bakerySettings.upsert({
    where: { id: 1 }, update: {},
    create: { id: 1, ...defaults, openingDays: week.map(day => day.day), pickupWindows: week },
  });
  for (const [position, [slug, name, description, category, price, dailyCapacity, photoAlt]] of products.entries()) {
    await db.product.upsert({ where: { slug }, update: {}, create: {
      slug, name, description, category, price: price * 100, dailyCapacity,
      photo: photoAlt ? "/products/" + slug + "-editorial.webp" : null, photoAlt: photoAlt || null, position,
    } });
  }

  const settings = await getSettings();
  const [date, specialDate] = selectableDates(settings);
  const catalog = await db.product.findMany();
  const today = localDate();
  const lastPickup = Array.from({ length: 7 }, (_, index) => addDays(today, -index - 1)).find(candidate =>
    pickupWindows(candidate, settings).length > 0);
  const examples = [
    ...everydayOrders.map(order => ({ ...order, date })),
    ...speltSpecial.map(order => ({ ...order, date: specialDate })),
    { date: lastPickup, label: "collected", name: "Jana Veselá", source: "PHONE", status: "COLLECTED", items: { "kvaskovy-chleb": 1, rohlik: 6 }, slot: 0 },
    { date: lastPickup, label: "no-show", name: "Martin Horák", source: "ONLINE", status: "NO_SHOW", items: { croissant: 3, kolac: 2 }, slot: 1 },
    { date: lastPickup, label: "cancelled", name: "Lucie Černá", source: "ONLINE", status: "CANCELLED", items: { "zitny-chleb": 1 }, slot: 0 },
  ] as const;

  for (const example of examples) {
    if (!example.date) continue;
    const windows = pickupWindows(example.date, settings);
    const window = windows[example.slot] ?? windows[0];
    if (!window) continue;
    const pickupDate = dateInDb(example.date);
    const identity = "synthetic:" + example.date + ":" + example.label;
    await transaction(async tx => {
      if (await tx.reservation.findUnique({ where: { idempotencyKey: identity } })) return;
      const items = Object.entries(example.items).map(([slug, quantity]) => {
        const product = catalog.find(entry => entry.slug === slug);
        if (!product) throw new Error("Seed product is missing.");
        return { product, quantity };
      });
      for (const { product, quantity } of items) {
        const override = await tx.dailyProductCapacity.findUnique({
          where: { productId_pickupDate: { productId: product.id, pickupDate } }, select: { capacity: true },
        });
        const [reserved, plan] = await Promise.all([
          tx.reservationItem.aggregate({ _sum: { quantity: true }, where: { productId: product.id, reservation: { pickupDate, ...consumesCapacity() } } }),
          tx.dailyProduction.findUnique({ where: { productId_pickupDate: { productId: product.id, pickupDate } }, select: { walkIn: true } }),
        ]);
        if (!product.active || (reserved._sum.quantity ?? 0) + (plan?.walkIn ?? 0) + quantity > (override?.capacity ?? product.dailyCapacity)) return;
      }
      await tx.reservation.create({ data: {
        pickupDate, windowStart: window.start, windowEnd: window.end, pickupEndsAt: window.endsAt,
        cutoffAt: cutoffFor(example.date!, settings), idempotencyKey: identity,
        tokenHash: hash(identity), reference: hash(identity).slice(0, 10).toUpperCase(), requestHash: hash(identity),
        name: example.name, email: example.source === "ONLINE" ? example.label + "@littlebakery.example" : null,
        source: example.source, status: example.status, paymentStatus: example.status === "COLLECTED" ? "PAID" : "UNPAID",
        items: { createMany: { data: items.map(({ product, quantity }) => ({
          productId: product.id, productName: product.name, unitPrice: product.price, quantity,
        })) } },
      } });
    });
  }
  if (date) {
    for (const [slug, quantity] of [["kvaskovy-chleb", 14], ["rohlik", 30], ["croissant", 8]] as const) {
      const product = catalog.find(entry => entry.slug === slug);
      if (!product?.active || await db.dailyProduction.findUnique({
        where: { productId_pickupDate: { productId: product.id, pickupDate: dateInDb(date) } },
      })) continue;
      try {
        await saveWalkInPlan(date, product.id, quantity);
      } catch (error) {
        if (!(error instanceof DomainError) || !["date", "capacity_below_plan"].includes(error.code)) throw error;
      }
    }

    const loaf = catalog.find(entry => entry.slug === "kvaskovy-chleb");
    const sampleDates = Array.from({ length: 10 }, (_, index) => addDays(date, -7 * (index + 1)))
      .filter(day => day < today && day !== lastPickup && pickupWindows(day, settings).length > 0).slice(0, 4);
    if (loaf?.active) for (const [index, day] of sampleDates.entries()) {
      const pickupDate = dateInDb(day);
      if (await db.dailyProduction.findUnique({ where: { productId_pickupDate: { productId: loaf.id, pickupDate } } })) continue;
      const collected = await db.reservationItem.aggregate({
        _sum: { quantity: true }, where: { productId: loaf.id, reservation: { pickupDate, status: "COLLECTED" } },
      });
      const walkInSold = [11, 13, 16, 10][index];
      const unsold = [2, 1, 3, 0][index];
      try {
        await saveClosing(day, [{ productId: loaf.id, actualProduced: (collected._sum.quantity ?? 0) + walkInSold + unsold, walkInSold, unsold }]);
      } catch (error) {
        if (!(error instanceof DomainError) || !["date", "closing_pending", "closing_balance"].includes(error.code)) throw error;
      }
    }
  }
  console.log("Demo catalog, reservations, and production scenarios are ready.");
}

seed().catch(error => { console.error(error instanceof Error ? error.message : "Seed failed."); process.exitCode = 1; })
  .finally(() => db.$disconnect());
