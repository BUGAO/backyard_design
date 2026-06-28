import { mkdirSync, readFileSync } from "node:fs";

import { chromium } from "playwright";
import { PNG } from "pngjs";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";
const outDir = process.env.GARDEN_VERIFY_OUT || "/tmp/garden-scene-verify";

mkdirSync(outDir, { recursive: true });

function pixelStats(path) {
  const png = PNG.sync.read(readFileSync(path));
  const buckets = new Map();
  let nonWhite = 0;

  for (let y = 0; y < png.height; y += 8) {
    for (let x = 0; x < png.width; x += 8) {
      const idx = (png.width * y + x) << 2;
      const r = png.data[idx];
      const g = png.data[idx + 1];
      const b = png.data[idx + 2];
      const a = png.data[idx + 3];
      if (a > 0 && (r < 245 || g < 245 || b < 245)) nonWhite += 1;
      buckets.set(`${Math.floor(r / 16)}-${Math.floor(g / 16)}-${Math.floor(b / 16)}`, true);
    }
  }

  return { colors: buckets.size, nonWhite };
}

const browser = await chromium.launch({ headless: true });
const cases = [
  { name: "desktop", viewport: { width: 1440, height: 1000 } },
  { name: "mobile", viewport: { width: 390, height: 900 }, isMobile: true }
];

try {
  for (const testCase of cases) {
    const page = await browser.newPage({ viewport: testCase.viewport, isMobile: Boolean(testCase.isMobile) });
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.getByLabel("Interactive 3D garden scene").waitFor({ state: "visible", timeout: 10000 });
    await page.locator("canvas").first().waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(900);

    const canvasBox = await page.locator("canvas").first().boundingBox();
    const buttons = await page.getByLabel("3D camera controls").locator("button").count();
    if (!canvasBox || canvasBox.width < 250 || canvasBox.height < 250) {
      throw new Error(`${testCase.name}: canvas is not properly sized: ${JSON.stringify(canvasBox)}`);
    }
    if (buttons < 4) {
      throw new Error(`${testCase.name}: expected camera controls, found ${buttons}`);
    }

    const path = `${outDir}/${testCase.name}.png`;
    await page.screenshot({ path, fullPage: true });
    const stats = pixelStats(path);
    console.log(`${testCase.name}: canvas=${Math.round(canvasBox.width)}x${Math.round(canvasBox.height)} colors=${stats.colors} nonWhite=${stats.nonWhite} screenshot=${path}`);
    if (stats.colors < 40 || stats.nonWhite < 1000) {
      throw new Error(`${testCase.name}: screenshot appears blank or too flat: ${JSON.stringify(stats)}`);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
