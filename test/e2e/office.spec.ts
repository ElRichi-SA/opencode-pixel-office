import { test, expect } from "@playwright/test";

// The fixture mutates server state, so the file runs serially: visuals and roles first.
test.describe.configure({ mode: "serial" });

test("the still office matches its visual baseline", async ({ page }) => {
  await page.goto("/?token=ctl&still=1&time=day");
  await expect(page.getByRole("img", { name: /Pixel office/ })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(900);
  await expect(page.locator("#office")).toHaveScreenshot("office.png", { maxDiffPixelRatio: 0.02 });
});

test("a viewer token is read-only", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: "http://127.0.0.1:4798" });
  const page = await context.newPage();
  await page.goto("/?token=view");
  await expect(page.locator("#role")).toHaveText("read-only");
  await expect(page.locator("#role")).toBeVisible();
  await expect(page.locator("textarea.order")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Approve all/ })).toHaveCount(0);
  await expect(page.locator("#usage-total")).not.toHaveText("—");
  await context.close();
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("selecting an agent moves the detail above the list", async ({ page }) => {
    await page.goto("/?token=ctl");
    await page.locator("button.agent", { hasText: "backend-dev" }).click();
    await expect(page.locator("body")).toHaveClass(/has-selection/);
    await expect(page.locator("textarea.order")).toBeVisible();
    const detail = await page.locator("#detail").boundingBox();
    const agents = await page.locator("#agents").boundingBox();
    expect(detail?.y ?? Infinity).toBeLessThan(agents?.y ?? 0);
  });

  test("the header keeps the logo and session menu while options live inside it", async ({ page }) => {
    await page.goto("/?token=ctl");
    await expect(page.locator("header h1")).toBeVisible();
    await expect(page.locator("#session-current")).toBeVisible();
    await expect(page.locator(".opts")).toBeHidden();
    await page.locator("#session-current").click();
    await expect(page.locator(".session-menu")).toBeVisible();
    await expect(page.getByText("Options", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Needs attention/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".session-menu")).toBeHidden();

    const floor = page.locator("#floor");
    await expect(floor).toBeVisible();
    await expect(floor).toContainText("Floor 1");
    await expect(floor.locator(".floor-elev")).toBeVisible();
    const floorBox = await floor.boundingBox();
    const stageBox = await page.locator("#stage").boundingBox();
    expect(floorBox?.y ?? Infinity).toBeLessThan(stageBox?.y ?? 0);
    await floor.click();
    await expect(floor).toHaveAttribute("aria-pressed", "true");
  });
});

test("the session switcher shows the current session and switches from the menu", async ({ page }) => {
  await page.goto("/?token=ctl");
  const current = page.locator("#session-current");
  await expect(current).toContainText("Sprint E2E");
  await expect(current.locator(".dot")).toHaveClass(/busy/);
  await expect(page.locator(".session-menu")).toBeHidden();
  await current.click();
  await expect(page.locator(".session-menu")).toBeVisible();
  await page.locator(".session-item", { hasText: "Second room" }).click();
  await expect(current).toContainText("Second room");
  await expect(page.locator(".session-menu")).toBeHidden();
});

test("approve all answers both pending permissions and audit records them", async ({ page }) => {
  await page.goto("/?token=ctl");
  await page.getByRole("button", { name: "Approve all (2)" }).click();
  await page.getByRole("button", { name: "Approve 2 requests?" }).click();
  await expect(page.getByRole("button", { name: /Approve all/ })).toHaveCount(0);

  await page.locator("#audit summary").click();
  await expect(page.locator("#audit-list")).toContainText("approval");
  await expect(page.locator("#audit-list")).toContainText("once");
});

test("all questions render once with descriptions and send waits for every answer", async ({ page }) => {
  await page.goto("/?token=ctl");
  await page.locator("button.agent", { hasText: "qa-tester" }).click();
  const detail = page.locator("#detail");
  await expect(detail.getByText("¿Qué base de datos?", { exact: true })).toBeVisible();
  await expect(detail.getByText("¿Qué framework?", { exact: true })).toBeVisible();
  await expect(detail.getByText("Relacional y potente", { exact: true })).toBeVisible();
  await expect(detail.getByText("React con SSR", { exact: true })).toBeVisible();
  const send = detail.getByRole("button", { name: "Send answers" });
  await expect(send).toBeDisabled();
  await detail.getByRole("button", { name: /Postgres/ }).click();
  await expect(send).toBeDisabled();
  await detail.getByRole("button", { name: /Next\.js/ }).click();
  await expect(send).toBeEnabled();
  await send.click();
  await expect(detail.getByText("¿Qué base de datos?", { exact: true })).toHaveCount(0);
});

test("queue, Stop & send and full conversations without leaving the office", async ({ page }) => {
  await page.goto("/?token=ctl");

  await page.locator("button.agent", { hasText: "jefe-oficina" }).click();
  await expect(page.getByText("Queued orders")).toBeVisible();
  await expect(page.getByText("Orden en cola E2E")).toBeVisible();

  await page.locator("textarea.order").fill("Cambia de rumbo");
  await page.getByRole("button", { name: "Stop & send" }).click();
  await expect(page.locator(".composer .fb")).toHaveText("stopped · order sent");
  await expect(page.getByText("Respuesta a: Cambia de rumbo")).toBeVisible();

  await page.locator("button.agent", { hasText: "backend-dev" }).click();
  const conversation = page.locator("#detail .tx-list");
  await expect(conversation).toContainText("Informe final completo.");
  await expect(conversation).toContainText("Segunda linea del informe.");

  await page.locator("textarea.order").fill("Nueva orden E2E");
  await page.locator("textarea.order").press("Enter");
  await expect(page.getByText("Respuesta a: Nueva orden E2E")).toBeVisible();
});

test("high contrast toggles and survives a reload", async ({ page }) => {
  await page.goto("/?token=ctl");
  await page.locator("#contrast").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "contrast");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "contrast");
});

test("the Spanish UI can be forced with ?lang=es", async ({ page }) => {
  await page.goto("/?token=ctl&lang=es");
  await expect(page.getByText("Asignaciones")).toBeVisible();
  await expect(page.getByPlaceholder("Buscar")).toBeVisible();
  await expect(page.getByRole("button", { name: /Requiere atención/ })).toBeVisible();
  await page.locator("button.agent", { hasText: "jefe-oficina" }).click();
  await expect(page.getByRole("button", { name: "Enviar orden" })).toBeVisible();
  await expect(page.getByText("Órdenes en cola")).toBeVisible();
});
