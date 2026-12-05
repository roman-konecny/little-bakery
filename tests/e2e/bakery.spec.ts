import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { money } from "../../src/lib/format";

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
    const readOpeningBatch = async () => parseInt(await planRow.getByRole("cell").nth(0).innerText(), 10) || 0;
    const readLaterBatch = async () => parseInt(await planRow.getByRole("cell").nth(1).innerText(), 10) || 0;
    const readTotal = async () => parseInt(await planRow.getByRole("cell").last().innerText(), 10);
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

test("saves a date-specific capacity and revalidates the cart when the pickup date changes", async ({ page, browser }) => {
  const db = new PrismaClient();
  const key = randomUUID();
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
    await admin.getByText("Kapacita rezervací na tento den", { exact: true }).click();
    expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const limitForm = admin.getByRole("form", { name: "Kapacita – " + product.name });
    await limitForm.getByLabel("Limit rezervací – " + product.name).fill("2");
    await limitForm.getByRole("button", { name: "Uložit" }).click();
    await expect(limitForm.getByRole("button", { name: "Obnovit výchozí" })).toBeVisible();
    const response = await page.request.post("/api/reservations", {
      headers: { origin: new URL(page.url()).origin },
      data: {
        key, date: first, window, name: "Availability fixture " + key, email: "private-fixture@example.test", phone: "",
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
  } finally {
    await staff.close();
    try {
      await db.reservation.deleteMany({ where: { name: "Availability fixture " + key, items: { some: { productId: product.id } } } });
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
  expect(detailHtml).toContain("<title>Kváskový chléb | Little bakery</title>");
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
