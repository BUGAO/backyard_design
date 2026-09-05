// 多边形绘制与顶点编辑验收（阶段 2A 阶段 3，设计文档 02 §7）
//
// 在运行中的工作台里（需要 go run ./cmd/server（scratch DB）与 npm run dev）：
//   1. 俯视（正交平面）→ 建造模式 → 「添加小径」进入绘制（十字光标、工具条换成绘制提示、data-scene-signature 不变）
//      → 在下层草坪空白处点四下 → Enter 闭合：签名多出一段 polygon:path、四个吸附到 0.1m 网格的顶点，
//      平面标签「小径 1」出现，选中卡显示「顶点 4 个」。
//   2. 拖第 0 个顶点向东 100px（拖拽中 data-dragging="true"）：签名里第一个点变化、锚点归心；⌃Z 撤销后签名逐字复原。
//   3. 「保存布局」（评估基于已保存布局）→ 种植模式 → 「添加山茶」attach → 点在小径中央落下 → 「查看规则评分」
//      里出现「山茶 阻挡了「小径 1」的通行净空」硬警告（需要 Go 服务的规则引擎）。
// 用法：GARDEN_VERIFY_URL=http://127.0.0.1:5173/ GARDEN_VERIFY_OUT=dist/verify/polygon node scripts/verify-polygon.mjs
// 会写库（保存布局 → 另存内置模板副本并更新设计的 templateId）：请用 scratch DB（GARDEN_DB_PATH=dist/verify/garden-verify.db）。

import { mkdirSync } from "node:fs";

import { chromium } from "playwright";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";
const outDir = process.env.GARDEN_VERIFY_OUT || "dist/verify/polygon";
mkdirSync(outDir, { recursive: true });

function assert(condition, message) {
  if (!condition) throw new Error(`verify-polygon: ${message}`);
}

// 签名的表面段（第 4 段）里 id 以 surface- 开头的项：{ id, x, z, shape, surface, points: [[x, z]…] }
function parseSurfaces(signature) {
  const segment = signature.split("§")[3] || "";
  return segment
    .split("|")
    .filter(Boolean)
    .map((item) => {
      const parts = item.split(":");
      const [id, x, z, , , shape, surface, points = ""] = parts;
      return {
        id,
        x: Number(x),
        z: Number(z),
        shape,
        surface,
        points: points ? points.split(";").map((point) => point.split("/").map(Number)) : []
      };
    });
}

const browser = await chromium.launch({ headless: true });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "花境设计工作台" }).waitFor({ state: "visible", timeout: 10000 });
  await page.waitForSelector(".scene-panel canvas", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector(".status-pill")?.textContent === "就绪", null, { timeout: 20000 });
  await page.waitForTimeout(1200);

  const scene = page.getByLabel("交互式 3D 花园场景");
  const readCamera = async () => JSON.parse((await scene.getAttribute("data-camera")) || "null");
  const readSignature = () => scene.getAttribute("data-scene-signature");
  const status = () => page.locator(".status-pill").textContent();
  const hint = () => page.locator(".scene-view-hint").textContent();
  const bodyCursor = () => page.evaluate(() => document.body.style.cursor || "");
  const isDrawing = () => page.evaluate(() => Boolean(window.__garden?.interactionStore?.getState().draw));
  const shot = (name) => page.screenshot({ path: `${outDir}/${name}.png` });

  // —— 1. 俯视 → 建造 → 添加小径 → 四点 → Enter ——
  await page.getByRole("button", { name: "俯视视角" }).click();
  await page.waitForSelector('.scene-panel[data-view="top"]', { timeout: 10000 });
  await page.waitForFunction(() => {
    const raw = document.querySelector(".scene-panel")?.dataset.camera;
    return Boolean(raw) && JSON.parse(raw).kind === "orthographic";
  }, null, { timeout: 10000 });
  await page.waitForTimeout(600);
  const fit = await readCamera();
  const canvas = await page.locator(".scene-panel canvas").first().boundingBox();
  const toScreen = (x, z) => ({
    x: canvas.x + canvas.width / 2 + (x - fit.target[0]) * fit.zoom,
    y: canvas.y + canvas.height / 2 + (z - fit.target[2]) * fit.zoom
  });

  await page.getByRole("button", { name: "建造模式" }).click();
  await page.waitForTimeout(200);
  const signatureBefore = await readSignature();
  await page.getByRole("button", { name: "添加小径" }).click();
  await page.waitForTimeout(200);
  assert(await isDrawing(), "clicking 添加小径 should start a polygon draw session (interactionStore.draw)");
  assert((await status()).includes("正在绘制小径"), `status should announce drawing, got "${await status()}"`);
  assert((await hint()).includes("Enter 闭合"), `toolbar hint should switch to the draw hint, got "${await hint()}"`);
  assert((await bodyCursor()) === "crosshair", `draw cursor should be crosshair, got "${await bodyCursor()}"`);
  assert((await readSignature()) === signatureBefore, "entering draw mode must not change the document");

  // 下层草坪东侧的空白：x 1.6..3.6、z 1.9..2.9（避开挡土墙沿种植带 z≤1.7、台阶下平台 x≤1.125、观赏草 z=3.2）
  const corners = [
    [1.6, 1.9],
    [3.6, 1.9],
    [3.6, 2.9],
    [1.6, 2.9]
  ];
  for (const [x, z] of corners) {
    const point = toScreen(x, z);
    await page.mouse.move(point.x, point.y);
    await page.waitForTimeout(60);
    await page.mouse.down();
    await page.waitForTimeout(30);
    await page.mouse.up();
    await page.waitForTimeout(120);
  }
  const drawn = await page.evaluate(() => window.__garden.interactionStore.getState().draw?.points ?? null);
  assert(Array.isArray(drawn) && drawn.length === 4, `four clicks should leave four vertices, got ${JSON.stringify(drawn)}`);
  await page.mouse.move(toScreen(2.6, 2.4).x, toScreen(2.6, 2.4).y);
  await page.waitForTimeout(150);
  await shot("01-drawing");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  assert(!(await isDrawing()), "Enter should close the polygon and end the draw session");
  assert((await bodyCursor()) === "", `cursor should be released after closing, got "${await bodyCursor()}"`);

  const afterDraw = await readSignature();
  const paths = parseSurfaces(afterDraw).filter((surface) => surface.id.startsWith("surface-"));
  assert(paths.length === 1, `expected one new surface segment, found ${paths.length}: ${afterDraw.split("§")[3]}`);
  const [path] = paths;
  assert(path.shape === "polygon" && path.surface === "path", `new surface should be a polygon path, got ${JSON.stringify(path)}`);
  assert(path.points.length === 4, `polygon path should have 4 points, got ${path.points.length}`);
  const absolute = path.points.map(([dx, dz]) => [Math.round((path.x + dx) * 100) / 100, Math.round((path.z + dz) * 100) / 100]);
  for (const [x, z] of absolute) {
    assert(Math.abs(x * 10 - Math.round(x * 10)) < 1e-6 && Math.abs(z * 10 - Math.round(z * 10)) < 1e-6, `vertex (${x}, ${z}) is not on the 0.1 m grid`);
  }
  for (const [x, z] of corners) {
    assert(absolute.some(([px, pz]) => Math.abs(px - x) <= 0.1 + 1e-6 && Math.abs(pz - z) <= 0.1 + 1e-6), `no vertex near (${x}, ${z}) in ${JSON.stringify(absolute)}`);
  }
  assert((await status()) === "已添加小径 1", `status after closing should be 已添加小径 1, got "${await status()}"`);
  await page.getByLabel("已选中小径 1").waitFor({ state: "visible", timeout: 5000 });
  const info = await page.locator('[aria-label="多边形信息"]').textContent();
  assert(info.includes("顶点 4 个"), `selection card should show 顶点 4 个, got "${info}"`);
  const label = page.locator(".plan-label", { hasText: "小径 1" });
  await label.first().waitFor({ state: "visible", timeout: 5000 });
  await shot("02-path-drawn");
  console.log(`polygon drawn: anchor=(${path.x}, ${path.z}) points=${JSON.stringify(absolute)} label=小径 1`);

  // —— 2. 拖第 0 个顶点向东 100px，⌃Z 复原 ——
  const vertex0 = absolute[0];
  const handle = toScreen(vertex0[0], vertex0[1]);
  await page.mouse.move(handle.x, handle.y);
  await page.waitForTimeout(80);
  await page.mouse.down();
  await page.waitForTimeout(60);
  let draggingSeen = false;
  for (let step = 1; step <= 20; step += 1) {
    await page.mouse.move(handle.x + (100 * step) / 20, handle.y);
    await page.waitForTimeout(16);
    if ((await scene.getAttribute("data-dragging")) === "true") draggingSeen = true;
  }
  assert(draggingSeen, "dragging the vertex handle should put the scene into data-dragging=true");
  await shot("03-vertex-drag");
  await page.mouse.up();
  await page.waitForTimeout(300);
  const afterDrag = await readSignature();
  const dragged = parseSurfaces(afterDrag).find((surface) => surface.id === path.id);
  assert(dragged, "the path must survive the vertex drag");
  const draggedAbsolute = dragged.points.map(([dx, dz]) => [Math.round((dragged.x + dx) * 100) / 100, Math.round((dragged.z + dz) * 100) / 100]);
  const expectedX = Math.round((vertex0[0] + 100 / fit.zoom) * 10) / 10;
  assert(Math.abs(draggedAbsolute[0][0] - expectedX) <= 0.1 + 1e-6, `vertex 0 should move ≈ ${expectedX} (100px / zoom ${fit.zoom}), got ${draggedAbsolute[0][0]}`);
  assert(Math.abs(draggedAbsolute[0][1] - vertex0[1]) <= 0.1 + 1e-6, `vertex 0 z should stay ≈ ${vertex0[1]}, got ${draggedAbsolute[0][1]}`);
  assert(dragged.points[0][0] !== path.points[0][0], "first relative point must change after the drag");
  for (let index = 1; index < 4; index += 1) {
    assert(Math.abs(draggedAbsolute[index][0] - absolute[index][0]) < 1e-6 && Math.abs(draggedAbsolute[index][1] - absolute[index][1]) < 1e-6, `vertex ${index} moved during a vertex-0 drag: ${JSON.stringify(draggedAbsolute[index])}`);
  }
  assert((await page.locator(".selection-card").count()) === 1, "vertex drag must keep the path selected");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(300);
  assert((await readSignature()) === afterDraw, "⌃Z should restore the exact pre-drag signature (one history entry per vertex drag)");
  assert((await status()).startsWith("已撤销："), `status should report the undo, got "${await status()}"`);
  console.log(`vertex drag: (${vertex0[0]}, ${vertex0[1]}) → (${draggedAbsolute[0][0]}, ${draggedAbsolute[0][1]}), undo restored the signature`);

  // —— 3. 保存布局 → 种植模式 → 山茶落在小径中央 → 通行净空硬警告 ——
  await page.locator("header").getByRole("button", { name: "保存布局" }).click();
  await page.getByText(/花园布局「.*」已保存/).waitFor({ state: "visible", timeout: 10000 });
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "种植模式" }).click();
  await page.waitForTimeout(200);
  const camellia = page.getByRole("button", { name: "添加山茶" });
  await camellia.scrollIntoViewIfNeeded();
  await camellia.click();
  await page.waitForTimeout(200);
  assert((await scene.getAttribute("data-dragging")) === "true", "clicking 添加山茶 should attach the new plant to the pointer");
  const drop = toScreen(2.6, 2.4);
  await page.mouse.move(drop.x, drop.y, { steps: 8 });
  await page.waitForTimeout(120);
  await page.mouse.down();
  await page.waitForTimeout(40);
  await page.mouse.up();
  await page.waitForTimeout(400);
  assert((await scene.getAttribute("data-dragging")) === "false", "the plant should be placed after the click");
  const placed = await readSignature();
  const match = placed.match(/camellia-1:(-?[\d.]+):(-?[\d.]+)/);
  assert(match, "camellia specimen 1 should be in the scene signature");
  const [cx, cz] = [Number(match[1]), Number(match[2])];
  assert(Math.abs(cx - 2.6) < 0.35 && Math.abs(cz - 2.4) < 0.35, `camellia should land near the path centre (2.6, 2.4), got (${cx}, ${cz})`);
  await page.getByRole("button", { name: "查看规则评分" }).click();
  const warning = page.getByRole("button", { name: /山茶 阻挡了「小径 1」的通行净空/ });
  await warning.waitFor({ state: "visible", timeout: 15000 });
  await shot("04-path-clearance-warning");
  console.log(`path clearance: camellia at (${cx}, ${cz}) inside 小径 1 → hard warning shown: ${(await warning.textContent()).trim()}`);

  console.log(`verify-polygon: 画小径（四点吸附 + 标签）、拖顶点 + 撤销、山茶落在小径上触发通行净空 全部通过；截图在 ${outDir}`);
} finally {
  await browser.close();
}
