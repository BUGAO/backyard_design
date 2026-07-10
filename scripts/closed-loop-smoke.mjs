import { chromium } from "playwright";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";

const browser = await chromium.launch({ headless: true });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Garden Design Workbench" }).waitFor({ state: "visible", timeout: 10000 });

  await page.getByRole("button", { name: "Save version" }).click();
  await page.getByRole("button", { name: "Copy design brief" }).waitFor({ state: "visible", timeout: 10000 });
  await page.getByRole("heading", { name: "Planting pack" }).waitFor({ state: "visible", timeout: 10000 });

  await page.getByLabel("Validation image URL").fill("https://example.test/garden-validation.png");
  await page.getByRole("button", { name: "Matches design" }).click();
  await page.getByRole("button", { name: "Layout tag" }).click();
  await page.getByRole("button", { name: "Attach reviewed image" }).click();
  await page.locator(".validation-card").first().waitFor({ state: "visible", timeout: 10000 });

  await page.getByRole("button", { name: "Edit planting positions" }).click();
  const editState = await page.getByLabel("Interactive 3D garden scene").getAttribute("data-constraint-overlay");
  if (editState !== "visible") throw new Error(`expected constraint overlay in edit mode, got ${editState}`);

  console.log("closed-loop smoke: version, brief, validation, planting pack, and edit constraints verified");
} finally {
  await browser.close();
}
