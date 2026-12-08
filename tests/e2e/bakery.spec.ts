import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import Stripe from "stripe";
import { demoAdminCredentials, publishedDemoCustomer } from "../../src/lib/demo-credentials";
import { addDays } from "../../src/lib/domain";
import { money } from "../../src/lib/format";
import { hashPassword } from "../../src/lib/security";

test("mobile guest booking reaches the tablet production and pickup workflow", async ({ page, context, browser }) => {
  const guestName = "Browser Guest " + Date.now();
  const phoneName = "Browser Phone " + Date.now();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  const homepageDate = page.getByLabel("Den vyzvednutí");
  const date = await homepageDate.inputValue();
  const otherDate = await homepageDate.locator("option").nth(1).getAttribute("value");
  if (!otherDate) throw new Error("The demo needs two available pickup dates.");
  await homepageDate.selectOption(otherDate);
  await expect(page).toHaveURL("/?date=" + otherDate);
  const rohlik = page.getByRole("article").filter({ hasText: "Křupavý rohlík" });
  await expect(rohlik).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await rohlik.getByRole("button", { name: "Přidat Křupavý rohlík" }).click();
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("link", { name: "Fotografie" })).toHaveCount(0);
  await footer.getByRole("link", { name: "Pro pekárnu" }).scrollIntoViewIfNeeded();
  const mobileCart = page.getByRole("link", { name: /Košík · 1 ks/ });
  const [cartBox, footerBox] = await Promise.all([mobileCart.boundingBox(), footer.boundingBox()]);
  expect(cartBox!.y + cartBox!.height).toBeLessThanOrEqual(footerBox!.y);
  await page.getByRole("link", { name: /Košík · 1 ks/ }).click();
  await expect(page).toHaveURL("/checkout");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const pickupFields = page.getByRole("group", { name: "Vyzvednutí" });
  const checkoutDate = pickupFields.getByLabel("Den vyzvednutí");
  await expect(checkoutDate).toHaveValue(date);
  const contactFields = page.getByRole("group", { name: "Kontaktní údaje" });
  const [contactBox, summaryBox] = await Promise.all([
    contactFields.boundingBox(), page.getByRole("heading", { name: "Souhrn rezervace" }).boundingBox(),
  ]);
  expect(summaryBox!.y).toBeGreaterThanOrEqual(contactBox!.y + contactBox!.height);
  const checkoutWindow = pickupFields.getByLabel("Čas vyzvednutí");
  await checkoutWindow.selectOption({ index: 1 });
  await page.getByLabel("Jméno a příjmení").fill(guestName);
  await checkoutDate.selectOption(otherDate);
  await expect(page).toHaveURL("/checkout?date=" + otherDate);
  await expect(checkoutWindow).toHaveValue("");
  await expect(page.getByLabel("Jméno a příjmení")).toHaveValue(guestName);
  await checkoutDate.selectOption(date);
  await expect(page).toHaveURL("/checkout?date=" + date);
  await checkoutWindow.selectOption({ index: 1 });
  await page.getByLabel("E-mail").fill("browser-guest@example.test");
  await page.getByLabel("Telefon").fill("+420 123 456 789");

  const adminContext = await browser.newContext({ viewport: { width: 920, height: 800 } });
  try {
    const admin = await adminContext.newPage();
    await admin.goto("/admin");
    await expect(admin).toHaveURL("/admin/login");
    await admin.getByLabel("E-mail").fill(process.env.DEMO_ADMIN_EMAIL!);
    await admin.getByLabel("Heslo").fill(process.env.DEMO_ADMIN_PASSWORD!);
    await admin.getByRole("button", { name: "Přihlásit se" }).click();
    await expect(admin).toHaveURL("/admin");
    await expect(admin.getByRole("link", { name: "Na web" })).toHaveAttribute("href", "/");
    await admin.goto("/admin?date=" + date);
    const planRow = admin.getByRole("row").filter({ hasText: "Křupavý rohlík" });
    const readOpeningBatch = async () => parseInt(await planRow.getByRole("cell").nth(4).innerText(), 10) || 0;
    const readLaterBatch = async () => parseInt(await planRow.getByRole("cell").nth(5).innerText(), 10) || 0;
    const readTotal = async () => parseInt(await planRow.getByRole("cell").first().innerText(), 10);
    await expect(admin.getByRole("columnheader", { name: "Do 07:30" })).toBeVisible();
    await expect(admin.getByRole("columnheader", { name: "Do 10:00" })).toBeVisible();
    const initialOpening = await readOpeningBatch();
    const initialLater = await readLaterBatch();
    const initialTotal = await readTotal();

    await page.getByRole("button", { name: "Potvrdit rezervaci" }).click();
    await expect(page).toHaveURL(/\/reservation\/[\w-]{43}$/);
    await expect(page.getByText("Potvrzeno", { exact: true })).toBeVisible();
    const guestUrl = page.url();
    const privateResponse = await context.request.get(guestUrl);
    expect(privateResponse.headers()["cache-control"]).toContain("no-store");
    expect(privateResponse.headers()["x-robots-tag"]).toContain("noindex");
    expect(privateResponse.headers()["referrer-policy"]).toBe("no-referrer");

    await admin.reload();
    expect(await readOpeningBatch()).toBe(initialOpening + 1);
    expect(await readLaterBatch()).toBe(initialLater);
    expect(await readTotal()).toBe(initialTotal + 1);

    await admin.goto("/admin/reservations?date=" + date);
    const received = admin.getByRole("group", { name: "Zaplaceno za vydané" }).locator("strong");
    const initialPaid = Number((await received.innerText()).replace(/[^\d,]/g, "").replace(",", ".")) * 100;
    const row = admin.getByRole("article", { name: guestName, exact: true });
    await expect(row.getByText("Potvrzeno", { exact: true })).toBeVisible();
    await row.getByRole("button", { name: "Připraveno", exact: true }).click();
    await expect(row.getByText("Připraveno", { exact: true })).toBeVisible();
    await row.getByRole("button", { name: "Vydat", exact: true }).click();
    const pickup = admin.getByRole("dialog", { name: "Vydat rezervaci" });
    await expect(pickup.getByText("Částka k úhradě")).toBeVisible();
    await pickup.getByRole("button", { name: "Zaplaceno a vydáno" }).click();
    await expect(row.getByText("Vyzvednuto", { exact: true })).toBeVisible();
    await expect(row.getByText("Zaplaceno", { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(received).toHaveText(money(initialPaid + 500));
    await page.reload();
    await expect(page.getByText("Vyzvednuto", { exact: true })).toBeVisible();

    await admin.setViewportSize({ width: 320, height: 568 });
    expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await admin.getByRole("button", { name: "Nová telefonická rezervace" }).click();
    const phone = admin.getByRole("dialog", { name: "Telefonická rezervace" });
    await phone.getByLabel("Jméno zákazníka").fill(phoneName);
    await expect(phone.getByLabel("Čas vyzvednutí")).not.toHaveValue("");
    await phone.getByLabel("Čas vyzvednutí").selectOption({ index: 1 });
    const addRohlík = phone.getByRole("button", { name: "Přidat kus – Křupavý rohlík" });
    await addRohlík.click();
    await addRohlík.click();
    await expect(phone.getByText("2 ks · celkem")).toBeVisible();
    await expect(phone.getByText(/^10\s*Kč$/)).toBeVisible();
    await phone.getByRole("button", { name: "Přidat rezervaci" }).click();
    const phoneRow = admin.getByRole("article", { name: phoneName, exact: true });
    await expect(phoneRow.getByText("Telefon", { exact: true }).filter({ visible: true })).toBeVisible();
    await admin.getByRole("link", { name: /^K přípravě/ }).click();
    await expect(phoneRow).toBeVisible();
    await phoneRow.getByRole("button", { name: "Připraveno", exact: true }).click();
    await expect(phoneRow).toBeHidden();
    await expect(admin).toHaveURL(/status=CONFIRMED/);
    await admin.getByRole("link", { name: /^K výdeji/ }).click();
    await phoneRow.getByRole("button", { name: "Vydat", exact: true }).click();
    await pickup.getByRole("button", { name: "Vydat bez platby" }).click();
    await admin.getByRole("link", { name: /^Vydané/ }).click();
    await expect(phoneRow.getByText("Nezaplaceno", { exact: true })).toBeVisible();
    await expect(received).toHaveText(money(initialPaid + 500));
    await phoneRow.getByRole("button", { name: "Zapsat platbu" }).click();
    await admin.getByRole("dialog", { name: "Zapsat platbu" }).getByRole("button", { name: "Potvrdit přijetí platby" }).click();
    await expect(phoneRow.getByText("Zaplaceno", { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(received).toHaveText(money(initialPaid + 1500));

    await admin.setViewportSize({ width: 920, height: 800 });
    await admin.goto("/admin?date=" + date);
    expect(await readOpeningBatch()).toBe(initialOpening + 1);
    expect(await readLaterBatch()).toBe(initialLater + 2);
    expect(await readTotal()).toBe(initialTotal + 3);
    await admin.emulateMedia({ media: "print" });
    await expect(admin.getByRole("navigation", { name: "Správa pekárny" })).toBeHidden();
    await expect(planRow).toBeVisible();
    await expect(admin.getByRole("columnheader", { name: "Do 10:00" })).toBeVisible();
  } finally {
    await adminContext.close();
    const db = new PrismaClient();
    try { await db.reservation.deleteMany({ where: { name: { in: [guestName, phoneName] } } }); }
    finally { await db.$disconnect(); }
  }
});

test("saves independent weekday pickup windows using native time controls", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/settings");
  await page.getByLabel("E-mail").fill(process.env.DEMO_ADMIN_EMAIL!);
  await page.getByLabel("Heslo").fill(process.env.DEMO_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await expect(page).toHaveURL("/admin");
  await page.getByRole("link", { name: "Nastavení" }).click();
  const toggle = page.getByRole("button", { name: "Upravit časy – Středa" });
  const windows = page.getByRole("group", { name: "Časy vyzvednutí – Středa" });
  await toggle.click();
  const starts = windows.getByLabel(/^Od – začátek okna /);
  await expect(starts.first()).toBeVisible();
  const originalCount = await starts.count();
  const originalStart = await starts.first().inputValue();
  await expect(starts.first()).toHaveAttribute("type", "time");
  await windows.getByRole("button", { name: "Přidat časové okno" }).click();
  await starts.last().fill("06:15");
  await windows.getByLabel("Do – konec okna " + (originalCount + 1)).fill("07:00");
  await page.getByRole("button", { name: "Uložit nastavení" }).click();
  await expect(page.getByText("Změna byla uložena.", { exact: true })).toBeVisible();
  await toggle.click();
  await expect(starts.first()).toHaveValue("06:15");
  await expect(starts).toHaveCount(originalCount + 1);
  const guest = await context.newPage();
  try {
    await guest.goto("/checkout");
    const dates = await guest.getByLabel("Den vyzvednutí").locator("option").evaluateAll(options =>
      options.map(option => (option as HTMLOptionElement).value));
    const wednesday = dates.find(date => new Date(date + "T12:00Z").getUTCDay() === 3);
    const tuesday = dates.find(date => new Date(date + "T12:00Z").getUTCDay() === 2);
    expect(wednesday).toBeTruthy();
    expect(tuesday).toBeTruthy();
    await guest.goto("/checkout?date=" + wednesday);
    await expect(guest.getByLabel("Čas vyzvednutí").locator('option[value="06:15–07:00"]')).toHaveCount(1);
    await guest.goto("/checkout?date=" + tuesday);
    await expect(guest.getByLabel("Čas vyzvednutí").locator('option[value="06:15–07:00"]')).toHaveCount(0);
  } finally { await guest.close(); }
  await windows.getByRole("button", { name: "Odebrat okno 1", exact: true }).click();
  const savedAgain = page.waitForResponse(response =>
    response.request().method() === "POST" && new URL(response.url()).pathname === "/admin/settings");
  await page.getByRole("button", { name: "Uložit nastavení" }).click();
  await savedAgain;
  await expect(page.getByText("Změna byla uložena.", { exact: true })).toBeVisible();
  await page.reload();
  await toggle.click();
  await expect(starts).toHaveCount(originalCount);
  await expect(starts.first()).toHaveValue(originalStart);
});

test("revalidates date-specific capacity when a phone order takes the last loaf", async ({ page, browser }) => {
  const db = new PrismaClient();
  const key = randomUUID();
  const phoneName = "Last loaf via phone " + key;
  const product = await db.product.create({ data: {
    slug: "e2e-availability-" + key, name: "Testovací bochník", category: "Chléb",
    description: "Testovací položka pro změnu data.", dailyCapacity: 3, price: 500,
  } });
  const staff = await browser.newContext({ viewport: { width: 320, height: 568 } });
  try {
    await page.goto("/checkout");
    const picker = page.getByLabel("Den vyzvednutí");
    const first = await picker.inputValue();
    const next = await picker.locator("option").nth(1).getAttribute("value");
    const window = await page.getByLabel("Čas vyzvednutí").locator("option").nth(1).getAttribute("value");
    if (!next || !window) throw new Error("The demo needs two available pickup dates.");
    const admin = await staff.newPage();
    await admin.goto("/admin/login");
    await admin.getByLabel("E-mail").fill(process.env.DEMO_ADMIN_EMAIL!);
    await admin.getByLabel("Heslo").fill(process.env.DEMO_ADMIN_PASSWORD!);
    await admin.getByRole("button", { name: "Přihlásit se" }).click();
    await expect(admin).toHaveURL("/admin");
    await admin.goto("/admin?date=" + first);
    await admin.getByText("Kapacita výroby na tento den", { exact: true }).click();
    expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const limitForm = admin.getByRole("form", { name: "Kapacita – " + product.name });
    await limitForm.getByLabel("Limit výroby – " + product.name).fill("2");
    await limitForm.getByRole("button", { name: "Uložit" }).click();
    await expect(limitForm.getByRole("button", { name: "Obnovit výchozí" })).toBeVisible();
    const response = await page.request.post("/api/reservations", {
      headers: { origin: new URL(page.url()).origin },
      data: {
        key, date: first, window, name: "Availability fixture " + key, email: "private-fixture@example.test", phone: "+420 123 456 789",
        items: [{ productId: product.id, quantity: 1 }],
      },
    });
    expect(response.status()).toBe(201);
    await page.goto("/?date=" + next);
    const loaf = page.getByRole("article").filter({ hasText: product.name });
    const add = loaf.getByRole("button", { name: "Přidat " + product.name });
    await add.click();
    await add.click();
    await add.click();
    await expect(loaf.getByLabel("Počet kusů – " + product.name)).toHaveText("3");
    await picker.selectOption(first);
    await expect(page).toHaveURL("/?date=" + first);
    await expect(loaf.getByLabel("Počet kusů – " + product.name)).toHaveText("1");
    await expect(page.getByText("Pro vybraný den jsme upravili množství podle dostupnosti.")).toBeVisible();
    await page.goto("/checkout?date=" + first);
    await page.getByLabel("Čas vyzvednutí").selectOption(window);
    await page.getByLabel("Jméno a příjmení").fill("Čekající zákazník");
    await page.getByLabel("E-mail").fill("last-loaf@example.test");
    await page.getByLabel("Telefon").fill("+420 123 456 789");
    await admin.goto("/admin/reservations?date=" + first);
    await admin.getByRole("button", { name: "Nová telefonická rezervace" }).click();
    const phone = admin.getByRole("dialog", { name: "Telefonická rezervace" });
    await phone.getByLabel("Jméno zákazníka").fill(phoneName);
    await phone.getByRole("button", { name: "Přidat kus – " + product.name }).click();
    await phone.getByRole("button", { name: "Přidat rezervaci" }).click();
    await expect(admin.getByRole("article", { name: phoneName })).toBeVisible();
    await page.getByRole("button", { name: "Potvrdit rezervaci" }).click();
    await expect(page.locator(".notice.error")).toBeVisible();
    await expect(page).toHaveURL("/checkout?date=" + first);
    await page.goto("/?date=" + first);
    await expect(add).toBeDisabled();
  } finally {
    await staff.close();
    try {
      await db.reservation.deleteMany({ where: {
        name: { in: ["Availability fixture " + key, phoneName, "Čekající zákazník"] },
        items: { some: { productId: product.id } },
      } });
      await db.product.delete({ where: { id: product.id } });
    } finally { await db.$disconnect(); }
  }
});

test("serves crawlable catalog content, demo robots rules and safe correlation headers", async ({ request }) => {
  const home = await request.get("/");
  const html = await home.text();
  expect(html).toContain('lang="cs"');
  expect(html).toContain("Kváskový chléb");
  expect(html).toContain("noindex");
  expect(html).toContain('rel="canonical"');
  expect(home.headers()["x-request-id"]).toMatch(/^[a-f0-9-]{36}$/);

  const detail = await request.get("/pecivo/kvaskovy-chleb?date=2000-01-01");
  const detailHtml = await detail.text();
  expect(detailHtml).toContain("<title>Kváskový chléb | Malé pekařství</title>");
  expect(detailHtml).toContain('/pecivo/kvaskovy-chleb"');
  expect(detailHtml).toContain("Kulatý kváskový bochník");
  expect((await request.get("/pecivo/retired-fixture")).status()).toBe(404);
  expect((await request.get("/reservation/invalid")).status()).toBe(404);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/pecivo/kvaskovy-chleb");
  expect(sitemap).not.toContain("/admin");
  expect(sitemap).not.toContain("/reservation/");
  expect((await (await request.get("/robots.txt")).text())).not.toContain("Sitemap:");
  expect((await request.get("/api/health/live")).status()).toBe(200);
  expect((await request.get("/api/health/ready")).status()).toBe(200);

  const login = await request.get("/admin", { maxRedirects: 0 });
  expect(login.status()).toBe(307);
  expect(login.headers()["location"]).toContain("/admin/login");
  const invalid = await request.post("/api/reservations", { data: { productId: "invalid" } });
  expect(invalid.status()).toBe(400);
  const failure = await invalid.json();
  expect(failure.requestId).toBe(invalid.headers()["x-request-id"]);
});

test("plans counter quantities on mobile and saves one balanced daily close", async ({ page }) => {
  const db = new PrismaClient();
  const product = await db.product.create({ data: {
    slug: "e2e-counter-" + randomUUID(), name: "Zkušební pečivo pro pult", category: "Chléb",
    description: "Testovací položka pro denní výrobu.", dailyCapacity: 6, price: 5000,
  } });
  try {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/");
    const date = await page.getByLabel("Den vyzvednutí").inputValue();
    await page.goto("/admin/login");
    await page.getByLabel("E-mail").fill(process.env.DEMO_ADMIN_EMAIL!);
    await page.getByLabel("Heslo").fill(process.env.DEMO_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Přihlásit se" }).click();
    await expect(page).toHaveURL("/admin");
    await page.goto("/admin?date=" + date);
    await page.getByText("Naplánovat pečivo na pult", { exact: true }).click();
    const plan = page.getByRole("form", { name: "Plán pro pult – " + product.name });
    await plan.getByLabel("Kusy na pult – " + product.name).fill("2");
    await plan.getByRole("button", { name: "Uložit" }).click();
    await expect(page.getByRole("status")).toHaveText("Změna byla uložena.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const cells = page.getByRole("row").filter({ hasText: product.name }).getByRole("cell");
    await expect(cells.nth(2)).toHaveText("2");
    await expect(cells.first()).toHaveText("2");
    await expect(cells.nth(3)).toHaveText("4");
    await page.emulateMedia({ media: "print" });
    await expect(plan).toBeHidden();
    await expect(page.getByRole("columnheader", { name: "Upéct celkem" })).toBeVisible();
    await page.emulateMedia({ media: "screen" });
    await page.goto("/?date=" + date);
    await expect(page.getByRole("article").filter({ hasText: product.name })).toContainText("4 ks k rezervaci");
    const past = addDays(date, -63);
    await page.goto("/admin?date=" + past);
    await page.getByText("Uzavřít den", { exact: true }).click();
    const close = page.getByRole("group", { name: new RegExp(product.name) });
    await close.getByLabel("Upečeno").fill("6");
    await close.getByLabel("Prodáno u pultu").fill("4");
    await close.getByLabel("Zbylo").fill("1");
    await page.getByRole("button", { name: "Uložit uzávěrku" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "musí upečené kusy odpovídat" })).toBeVisible();
    await expect(close.getByLabel("Prodáno u pultu")).toHaveValue("4");
    await expect(close.getByLabel("Zbylo")).toHaveValue("1");
    await close.getByLabel("Upečeno").fill("5");
    await page.getByRole("button", { name: "Uložit uzávěrku" }).click();
    await expect(page.getByText("Záznam uložen")).toBeVisible();
    await expect(close.getByLabel("Zbylo")).toHaveValue("1");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  } finally {
    await db.product.delete({ where: { id: product.id } });
    await db.$disconnect();
  }
});

test("uses bakery opt-in for recurring management and keeps generated orders when disabled", async ({ page, request }) => {
  test.skip(process.env.RELEASE_RECURRING !== "true", "Recurring release is needed for this browser scenario.");
  const db = new PrismaClient();
  const oldSettings = await db.bakerySettings.findUniqueOrThrow({ where: { id: 1 } });
  const name = "Recurring browser fixture " + randomUUID();
  const product = await db.product.create({ data: {
    slug: "e2e-weekly-" + randomUUID(), name: "Zkušební týdenní pečivo", category: "Chléb",
    description: "Testovací položka pro týdenní objednávku.", dailyCapacity: 4, price: 5000,
  } });
  const path = "/admin/reservations/recurring";
  try {
    await db.bakerySettings.update({ where: { id: 1 }, data: { recurringEnabled: false } });
    await page.goto("/checkout");
    const date = await page.getByLabel("Den vyzvednutí").inputValue();
    const window = await page.getByLabel("Čas vyzvednutí").locator("option").nth(1).getAttribute("value");
    const response = await request.post("/api/reservations", {
      headers: { origin: new URL(page.url()).origin },
      data: { key: randomUUID(), date, window, name, email: "weekly-fixture@example.test", phone: "+420 123 456 789", items: [{ productId: product.id, quantity: 1 }] },
    });
    expect(response.status()).toBe(201);
    await page.goto("/admin/login");
    await page.getByLabel("E-mail").fill(process.env.DEMO_ADMIN_EMAIL!);
    await page.getByLabel("Heslo").fill(process.env.DEMO_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Přihlásit se" }).click();
    await expect(page).toHaveURL("/admin");
    expect((await page.goto(path))?.status()).toBe(404);
    await page.goto("/admin/settings");
    const setting = page.getByRole("switch", { name: "Týdenní rezervace" });
    await setting.check();
    await expect(page.getByRole("status")).toHaveText("Změna byla uložena.");
    await page.goto("/admin/reservations?date=" + date);
    await page.getByRole("button", { name: "Detail rezervace – " + name }).click();
    await page.getByRole("link", { name: "Založit týdenní odběr" }).click();
    await page.getByRole("checkbox", { name: "Zákazník souhlasil s týdenním odběrem." }).check();
    await page.getByRole("button", { name: "Založit odběr" }).click();
    const profile = page.getByRole("article").filter({ hasText: name });
    await profile.getByRole("button", { name: "Doplnit termíny" }).click();
    await expect(page.getByRole("status")).toContainText(/Nově rezervované termíny: [1-9]/);
    await profile.getByRole("button", { name: "Pozastavit" }).click();
    await expect(profile.getByText("Pozastaveno")).toBeVisible();
    await page.goto("/admin/settings");
    await setting.uncheck();
    await expect(page.getByRole("status")).toHaveText("Změna byla uložena.");
    expect((await page.goto(path))?.status()).toBe(404);
    await page.goto("/admin/reservations?date=" + addDays(date, 7));
    const order = page.getByRole("article", { name });
    await expect(order).toContainText("Opakovaná");
    await order.getByRole("button", { name: "Připraveno" }).click();
    await expect(order.getByRole("button", { name: /Vydat/ })).toBeVisible();
  } finally {
    const plans = await db.recurringSchedule.findMany({ where: { originReservation: { name } }, select: { id: true } });
    for (const { id } of plans) {
      await db.reservation.deleteMany({ where: { recurringScheduleId: id } });
      await db.recurringSchedule.delete({ where: { id } });
    }
    await db.reservation.deleteMany({ where: { name } });
    await db.bakerySettings.update({ where: { id: 1 }, data: { recurringEnabled: oldSettings.recurringEnabled } });
    await db.product.delete({ where: { id: product.id } });
    await db.$disconnect();
  }
});

test("turns demand advice on and off and keeps the existing plan", async ({ page }) => {
  test.skip(process.env.RELEASE_DEMAND_RECOMMENDATIONS !== "true", "The recommendations release is needed for this browser scenario.");
  const db = new PrismaClient();
  const settings = await db.bakerySettings.findUniqueOrThrow({ where: { id: 1 } });
  try {
    await db.bakerySettings.update({ where: { id: 1 }, data: { recommendationsEnabled: false } });
    await page.goto("/");
    const date = await page.getByLabel("Den vyzvednutí").inputValue();
    await page.goto("/admin/login");
    await page.getByLabel("E-mail").fill(process.env.DEMO_ADMIN_EMAIL!);
    await page.getByLabel("Heslo").fill(process.env.DEMO_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Přihlásit se" }).click();
    await expect(page).toHaveURL("/admin");
    const path = "/admin?date=" + date;
    await page.goto(path);
    const openPlan = page.getByText("Naplánovat pečivo na pult", { exact: true });
    const loaf = page.getByRole("form", { name: "Plán pro pult – Kváskový chléb" });
    await openPlan.click();
    const planned = await loaf.getByRole("spinbutton").inputValue();
    await expect(loaf).not.toContainText("Doporučení");
    await page.goto("/admin/settings");
    const enabled = page.getByRole("switch", { name: "Doporučení pro pult" });
    await enabled.check();
    await expect(page.getByRole("status")).toHaveText("Změna byla uložena.");
    await page.goto(path);
    await openPlan.click();
    await expect(loaf).toContainText(/Doporučení \d+ ks/);
    await expect(loaf).toContainText("Vynechané vyprodané dny");
    await expect(loaf.getByRole("spinbutton")).toHaveValue(planned);
    await expect(page.getByRole("form", { name: "Plán pro pult – Křupavý rohlík" })).toContainText("Málo údajů");

    await page.goto("/admin/settings");
    await expect(enabled).toBeChecked();
    await enabled.uncheck();
    await expect(page.getByRole("status")).toHaveText("Změna byla uložena.");
    await expect(enabled).not.toBeChecked();
    await page.goto(path);
    await openPlan.click();
    await expect(loaf).not.toContainText("Doporučení");
    await expect(loaf.getByRole("spinbutton")).toHaveValue(planned);
  } finally {
    await db.bakerySettings.update({ where: { id: 1 }, data: { recommendationsEnabled: settings.recommendationsEnabled } });
    await db.$disconnect();
  }
});

test("customer account owns only bookings made while signed in and has no admin access", async ({ page, browser }) => {
  test.skip(process.env.RELEASE_CUSTOMER_ACCOUNTS !== "true", "The accounts release is needed for this browser scenario.");
  const db = new PrismaClient();
  const settings = await db.bakerySettings.findUniqueOrThrow({ where: { id: 1 } });
  const email = process.env.DEMO_ADMIN_EMAIL!;
  const name = "Account browser fixture " + randomUUID();
  const product = await db.product.create({ data: {
    slug: "e2e-account-" + randomUUID(), name: "Pečivo pro účet", category: "Chléb",
    description: "Testovací položka pro účet.", dailyCapacity: 5, price: 2500,
  } });
  const staff = await browser.newContext();
  try {
    await db.bakerySettings.update({ where: { id: 1 }, data: { customerAccountsEnabled: false } });
    expect((await page.goto("/account"))?.status()).toBe(404);
    const disabledProviders = await (await page.request.get("/api/auth/providers")).json();
    expect(disabledProviders).not.toHaveProperty("customer");
    expect(disabledProviders).not.toHaveProperty("customer-demo");
    const admin = await staff.newPage();
    await admin.goto("/admin/login");
    await admin.getByLabel("E-mail").fill(email);
    await admin.getByLabel("Heslo").fill(process.env.DEMO_ADMIN_PASSWORD!);
    await admin.getByRole("button", { name: "Přihlásit se" }).click();
    await expect(admin).toHaveURL("/admin");
    await admin.goto("/admin/settings");
    const toggle = admin.getByRole("switch", { name: "Zákaznické účty" });
    await toggle.check();
    await expect(admin.getByRole("status")).toHaveText("Změna byla uložena.");
    await expect(toggle).toBeChecked();
    await page.goto("/checkout");
    const date = await page.getByLabel("Den vyzvednutí").inputValue();
    const window = await page.getByLabel("Čas vyzvednutí").locator("option").nth(1).getAttribute("value");
    const order = { date, window, name, email, phone: "+420 123 456 789", items: [{ productId: product.id, quantity: 1 }] };
    const submit = (address?: string) => page.request.post("/api/reservations", {
      headers: { origin: new URL(page.url()).origin },
      data: { ...order, ...(address ? { email: address } : {}), key: randomUUID() },
    });
    const guest = await submit();
    expect(guest.status()).toBe(201);
    const guestOrder = await db.reservation.findFirstOrThrow({ where: { name, customerId: null } });

    await page.goto("/account/register");
    await page.getByLabel("Jméno a příjmení").fill(name);
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Heslo").fill("fixture-customer-password");
    await page.getByRole("button", { name: "Vytvořit účet" }).click();
    await expect(page).toHaveURL("/account?registered=1");
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Heslo").fill("fixture-customer-password");
    await page.getByRole("button", { name: "Přihlásit se" }).click();
    await expect(page.getByRole("button", { name: "Odhlásit se" })).toBeVisible();
    await expect(page.getByText(guestOrder.reference)).toHaveCount(0);
    expect((await page.goto("/account/reservations/" + guestOrder.id))?.status()).toBe(404);
    await page.goto("/admin");
    await expect(page).toHaveURL("/admin/login");

    await page.goto("/checkout");
    await expect(page.getByLabel("E-mail")).toHaveValue(email);
    expect((await submit("forged@example.test")).status()).toBe(201);
    const memberOrder = await db.reservation.findFirstOrThrow({ where: { name, customerId: { not: null } } });
    expect(memberOrder.email).toBe(email);
    await page.goto("/account");
    await page.getByRole("link", { name: new RegExp(memberOrder.reference) }).click();
    await expect(page.getByRole("heading", { name: "Vaše rezervace" })).toBeVisible();
    await page.getByRole("button", { name: "Zrušit rezervaci" }).click();
    await expect(page.getByText("Zrušeno", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Zpět na můj účet" })).toHaveAttribute("href", "/account");
  } finally {
    await staff.close();
    await db.reservation.deleteMany({ where: { name } });
    await db.customer.deleteMany({ where: { name } });
    await db.product.delete({ where: { id: product.id } });
    await db.bakerySettings.update({ where: { id: 1 }, data: { customerAccountsEnabled: settings.customerAccountsEnabled } });
    await db.$disconnect();
  }
});

test("mobile demo credentials appear on their respective sign-in pages", async ({ page }) => {
  const demo = demoAdminCredentials();
  test.skip(!demo || process.env.RELEASE_CUSTOMER_ACCOUNTS !== "true", "The published demo and accounts release are required.");
  const db = new PrismaClient();
  const { customerAccountsEnabled } = await db.bakerySettings.findUniqueOrThrow({ where: { id: 1 } });
  try {
    await page.setViewportSize({ width: 320, height: 640 });
    await db.bakerySettings.update({ where: { id: 1 }, data: { customerAccountsEnabled: false } });
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    await expect(footer.getByText("Ukázkové přihlášení", { exact: true })).toHaveCount(0);
    await page.goto("/admin/login");
    await page.getByText("Ukázkové přihlášení", { exact: true }).click();
    await expect(page.getByText(demo!.email, { exact: true })).toBeVisible();
    await expect(page.getByText(publishedDemoCustomer.email, { exact: true })).toHaveCount(0);
    expect((await page.goto("/account"))?.status()).toBe(404);

    await db.bakerySettings.update({ where: { id: 1 }, data: { customerAccountsEnabled: true } });
    await page.goto("/account");
    await page.getByText("Ukázkové přihlášení", { exact: true }).click();
    await expect(page.getByText(publishedDemoCustomer.email, { exact: true })).toBeVisible();
    await expect(page.getByText(demo!.email, { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.getByLabel("E-mail").fill(publishedDemoCustomer.email);
    await page.getByLabel("Heslo").fill(publishedDemoCustomer.password);
    await page.getByRole("button", { name: "Přihlásit se" }).click();
    await expect(page.getByText(publishedDemoCustomer.name, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Odhlásit se" })).toBeVisible();
    await page.goto("/admin");
    await expect(page).toHaveURL("/admin/login");
  } finally {
    await db.bakerySettings.update({ where: { id: 1 }, data: { customerAccountsEnabled } });
    await db.$disconnect();
  }
});

test("Stripe return waits for a signed webhook before confirming", async ({ page, request }) => {
  test.skip(process.env.E2E_STRIPE_WEBHOOK !== "true", "The fixture uses isolated webhook credentials.");
  const db = new PrismaClient();
  const marker = randomUUID();
  const token = randomBytes(32).toString("base64url");
  const product = await db.product.create({ data: {
    slug: "e2e-payment-" + marker, name: "Pečivo pro test platby", category: "Chléb",
    description: "Testovací položka pro webhook.", dailyCapacity: 1, price: 6500,
  } });
  try {
    await page.goto("/");
    const date = await page.getByLabel("Den vyzvednutí").inputValue();
    const origin = new URL(page.url()).origin;
    const hourAhead = new Date(Date.now() + 3600000);
    const sessionId = "cs_test_" + marker.replaceAll("-", "");
    const order = await db.reservation.create({ data: {
      idempotencyKey: marker, requestHash: marker, reference: marker.slice(0, 10),
      tokenHash: createHash("sha256").update(token).digest("hex"), source: "ONLINE", name: "Stripe fixture " + marker,
      pickupDate: new Date(date + "T00:00:00Z"), windowStart: "07:30", windowEnd: "10:00",
      pickupEndsAt: new Date(date + "T09:00:00Z"), cutoffAt: hourAhead, status: "PENDING_PAYMENT",
      items: { create: { productId: product.id, productName: product.name, quantity: 1, unitPrice: 6500 } },
      checkoutPayment: { create: { expiresAt: hourAhead, amount: 6500, sessionId } },
    }, include: { checkoutPayment: true } });
    const payment = order.checkoutPayment!;
    const returned = "/checkout/payment/" + payment.id;
    await page.context().addCookies([{ name: "bakery-payment-" + payment.id, value: token, url: origin, httpOnly: true, sameSite: "Lax" }]);
    await page.goto(returned);
    await expect(page.getByRole("status")).toHaveText("Čeká na platbu");
    const payload = JSON.stringify({
      id: "evt_" + marker, livemode: false, type: "checkout.session.completed",
      data: { object: {
        id: sessionId, object: "checkout.session", livemode: false, mode: "payment",
        client_reference_id: payment.id, status: "complete", payment_status: "paid",
        payment_intent: "pi_" + marker.replaceAll("-", ""), amount_total: 6500, currency: "czk",
      } },
    });
    const endpoint = "/api/stripe/webhook";
    expect((await request.post(endpoint, { data: payload, headers: { "stripe-signature": "invalid" } })).status()).toBe(400);
    await expect(page.getByRole("status")).toHaveText("Čeká na platbu");
    const sdk = new Stripe("sk_test_disposable_fixture");
    const signature = sdk.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET! });
    expect((await request.post(endpoint, { data: payload, headers: { "stripe-signature": signature } })).status()).toBe(204);
    await expect(page.getByText("Zaplaceno kartou přes Stripe (test).")).toBeVisible({ timeout: 10000 });
    expect((await db.reservation.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("CONFIRMED");
    expect((await request.post(endpoint, { data: payload, headers: { "stripe-signature": signature } })).status()).toBe(204);
  } finally {
    await db.reservation.deleteMany({ where: { idempotencyKey: marker } });
    await db.product.delete({ where: { id: product.id } });
    await db.$disconnect();
  }
});

test("demo checkout can decline, approve, and refund without Stripe", async ({ page, browser, request }) => {
  test.skip(process.env.STRIPE_DEMO_MODE !== "true" || process.env.RELEASE_STRIPE_PAYMENTS !== "true", "The simulator release is needed.");
  const db = new PrismaClient();
  const previous = await db.bakerySettings.findUniqueOrThrow({ where: { id: 1 } });
  const marker = randomUUID();
  const name = "Simulated payment " + marker;
  const product = await db.product.create({ data: {
    slug: "e2e-demo-" + marker, name: "Testovací kváskový bochník", category: "Chléb",
    description: "Testovací položka pro simulovanou platbu.", dailyCapacity: 1, price: 6500,
  } });
  const staff = await browser.newContext();
  try {
    await db.bakerySettings.update({ where: { id: 1 }, data: { stripePaymentsEnabled: false } });
    const admin = await staff.newPage();
    await admin.goto("/admin/login");
    await admin.getByLabel("E-mail").fill(process.env.DEMO_ADMIN_EMAIL!);
    await admin.getByLabel("Heslo").fill(process.env.DEMO_ADMIN_PASSWORD!);
    await admin.getByRole("button", { name: "Přihlásit se" }).click();
    await expect(admin).toHaveURL("/admin");
    await admin.goto("/admin/settings");
    await admin.getByRole("switch", { name: "Testovací platby kartou" }).check();
    await expect(admin.getByText("Změna byla uložena.")).toBeVisible();
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/");
    const dates = page.getByLabel("Den vyzvednutí");
    const date = await dates.locator("option").last().getAttribute("value");
    if (!date) throw new Error("An available pickup date is required.");
    await dates.selectOption(date);
    await page.getByRole("button", { name: "Přidat " + product.name }).click();
    await page.goto("/checkout?date=" + date);
    await page.getByLabel("Čas vyzvednutí").selectOption({ index: 1 });
    await page.getByLabel("Jméno a příjmení").fill(name);
    await page.getByLabel("E-mail").fill("demo-payment@example.test");
    await page.getByLabel("Telefon").fill("+420 123 456 789");
    await page.getByRole("radio", { name: "Kartou nanečisto (demo)" }).check();
    await page.getByRole("button", { name: "Přejít k platbě" }).click();
    await expect(page.getByRole("heading", { name: "Simulace platby" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    expect((await request.get(page.url())).status()).toBe(404);
    await page.getByRole("button", { name: "Simulovat zamítnutí" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("zamítnuta");
    const order = await db.reservation.findFirstOrThrow({ where: { name }, include: { checkoutPayment: true } });
    expect(order).toMatchObject({ status: "PENDING_PAYMENT", checkoutPayment: { provider: "DEMO", amount: 6500 } });
    await page.getByRole("button", { name: "Simulovat úspěšnou platbu" }).click();
    await expect(page.getByText("Zaplaceno nanečisto.")).toBeVisible();
    await expect(page.getByRole("status")).toHaveText("Potvrzeno");
    const receipt = page.url();
    await page.getByRole("link", { name: "Zpět na nabídku" }).click();
    const cart = page.getByRole("link", { name: "Přejít k rezervaci" });
    await expect(cart.locator("strong")).toHaveText("0");
    await page.getByRole("button", { name: "Přidat Kváskový chléb", exact: true }).click();
    await page.goto(receipt);
    await page.getByRole("button", { name: "Zrušit rezervaci" }).click();
    await expect(page.getByText("Vrácení platby bylo simulováno.")).toBeVisible();
    expect(await db.reservation.findUniqueOrThrow({ where: { id: order.id }, include: { checkoutPayment: true } }))
      .toMatchObject({ status: "CANCELLED", checkoutPayment: { provider: "DEMO", status: "REFUNDED" } });
    await page.getByRole("link", { name: "Zpět na nabídku" }).click();
    await expect(cart.locator("strong")).toHaveText("1");
  } finally {
    await staff.close();
    await db.reservation.deleteMany({ where: { name } });
    await db.product.delete({ where: { id: product.id } });
    await db.bakerySettings.update({ where: { id: 1 }, data: { stripePaymentsEnabled: previous.stripePaymentsEnabled } });
    await db.$disconnect();
  }
});

test("customer earns a tenth stamp at pickup and can claim a free loaf", async ({ page, browser }) => {
  test.skip(process.env.RELEASE_LOYALTY_CARDS !== "true" || process.env.RELEASE_CUSTOMER_ACCOUNTS !== "true", "The loyalty release is needed.");
  const db = new PrismaClient();
  const previous = await db.bakerySettings.findUniqueOrThrow({ where: { id: 1 } });
  const marker = randomUUID();
  const name = "Loyalty browser " + marker;
  const email = marker + "@example.test";
  const password = "loyalty-test-password";
  const customer = await db.customer.create({ data: { name, email, passwordHash: hashPassword(password) } });
  const product = await db.product.create({ data: {
    slug: "e2e-loyalty-" + marker, name: "Chléb pro věrnostní kartu", category: "Chléb",
    description: "Testovací položka pro věrnostní kartu.", dailyCapacity: 30, price: 6500,
  } });
  const staff = await browser.newContext();
  try {
    await db.bakerySettings.update({ where: { id: 1 }, data: { customerAccountsEnabled: true, loyaltyEnabled: true } });
    const admin = await staff.newPage();
    await admin.goto("/admin/login");
    await admin.getByLabel("E-mail").fill(process.env.DEMO_ADMIN_EMAIL!);
    await admin.getByLabel("Heslo").fill(process.env.DEMO_ADMIN_PASSWORD!);
    await admin.getByRole("button", { name: "Přihlásit se" }).click();
    await expect(admin).toHaveURL("/admin");
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/account");
    await page.getByLabel("E-mail").fill(email);
    await page.getByLabel("Heslo").fill(password);
    await page.getByRole("button", { name: "Přihlásit se" }).click();
    const card = page.getByRole("region", { name: "Věrnostní karta" });
    await expect(card).toContainText("0 / 10");
    await page.goto("/checkout");
    const date = await page.getByLabel("Den vyzvednutí").inputValue();
    const window = await page.getByLabel("Čas vyzvednutí").locator("option").nth(1).getAttribute("value");
    const booking = await page.request.post("/api/reservations", {
      headers: { origin: new URL(page.url()).origin },
      data: { date, window, name, email, phone: "+420 123 456 789", items: [{ productId: product.id, quantity: 10 }], key: randomUUID() },
    });
    expect(booking.status()).toBe(201);
    await admin.goto("/admin/reservations?date=" + date);
    const row = admin.getByRole("article", { name, exact: true });
    await row.getByRole("button", { name: "Připraveno" }).click();
    await row.getByRole("button", { name: "Vydat", exact: true }).click();
    await admin.getByRole("button", { name: "Zaplaceno a vydáno" }).click();
    await expect(row.getByText("Vyzvednuto")).toBeVisible();
    await page.goto("/account");
    await expect(card).toContainText("10 / 10");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    await page.goto("/");
    await page.getByRole("button", { name: "Přidat " + product.name }).click();
    await page.goto("/checkout");
    await page.getByLabel("Čas vyzvednutí").selectOption({ index: 1 });
    await page.getByLabel("Telefon").fill("+420 123 456 789");
    await page.getByLabel("Věrnostní odměna").selectOption(product.id);
    await expect(page.getByText("Bez platby.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Potvrdit rezervaci" }).click();
    await expect(page.getByText("1 ks zdarma za razítka")).toBeVisible();
    await page.getByRole("button", { name: "Zrušit rezervaci" }).click();
    await expect(page.getByText("Zrušeno", { exact: true })).toBeVisible();
    await page.goto("/account");
    await expect(card).toContainText("10 / 10");
  } finally {
    await staff.close();
    await db.reservation.deleteMany({ where: { customerId: customer.id } });
    await db.customer.delete({ where: { id: customer.id } });
    await db.product.delete({ where: { id: product.id } });
    await db.bakerySettings.update({ where: { id: 1 }, data: {
      loyaltyEnabled: previous.loyaltyEnabled, customerAccountsEnabled: previous.customerAccountsEnabled,
    } });
    await db.$disconnect();
  }
});

test("demo providers keep browser profiles and admin access separate", async ({ page, browser }) => {
  test.skip(process.env.DEMO_SOCIAL_LOGIN !== "true" || process.env.RELEASE_CUSTOMER_ACCOUNTS !== "true", "The demo sign-in release is needed.");
  const db = new PrismaClient();
  const previous = await db.bakerySettings.findUniqueOrThrow({ where: { id: 1 } });
  const users = new Set<string>();
  const other = await browser.newContext();

  async function login(account: typeof page, provider: string) {
    const demo = account.getByRole("region", { name: "Přihlášení nanečisto" });
    await demo.getByRole("button", { name: provider, exact: true }).click();
    await expect(account.getByText("Ukázkový zákazník · " + provider, { exact: true })).toBeVisible();
    const session = await (await account.request.get("/api/auth/session")).json();
    expect(session.actor).toBe("customer");
    expect(session.subject).toEqual(expect.any(String));
    users.add(session.subject);
    return session.subject as string;
  }

  async function logout() {
    await page.getByRole("button", { name: "Odhlásit se", exact: true }).click();
    await expect(page.getByRole("region", { name: "Přihlášení nanečisto" })).toBeVisible();
  }

  try {
    await db.bakerySettings.update({ where: { id: 1 }, data: { customerAccountsEnabled: true } });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/account");
    const origin = new URL(page.url()).origin;
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const google = await login(page, "Google");
    expect(new URL(page.url()).origin).toBe(origin);
    const denied = await page.request.get("/admin", { maxRedirects: 0 });
    expect(denied.status()).toBe(307);
    expect(denied.headers()["location"]).toContain("/admin/login");
    await logout();
    const seznam = await login(page, "Seznam.cz");
    await logout();
    const facebook = await login(page, "Facebook");
    await logout();
    expect(await login(page, "Google")).toBe(google);

    const isolated = await other.newPage();
    await isolated.goto("/account");
    const isolatedGoogle = await login(isolated, "Google");
    expect(new Set([google, seznam, facebook, isolatedGoogle]).size).toBe(4);
    expect(await db.customer.count({ where: { id: { in: [...users] }, passwordHash: null, demoIdentity: { not: null } } })).toBe(4);

    await db.bakerySettings.update({ where: { id: 1 }, data: { customerAccountsEnabled: false } });
    expect(await (await page.request.get("/api/auth/providers")).json()).not.toHaveProperty("customer-demo");
    expect((await page.goto("/account"))?.status()).toBe(404);
  } finally {
    await other.close();
    await db.customer.deleteMany({ where: { id: { in: [...users] } } });
    await db.bakerySettings.update({ where: { id: 1 }, data: { customerAccountsEnabled: previous.customerAccountsEnabled } });
    await db.$disconnect();
  }
});
