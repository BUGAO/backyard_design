// 阶段 2A 截图自审（记忆规则「改完截图自审」的自动化部分）
//
// 在运行中的工作台里（需要 go run ./cmd/server 与 npm run dev）用 1440×900 视口截取：
//   01 平面视角：冠幅圆 + 名称标签叠在叶片上（overlay）   02 「平面符号」：叶片隐藏，只留冠幅圆与标签
//   03 建造模式选中西侧向阳花床：8 个缩放手柄            04 拖东边手柄到台阶下石板平台西边：尺寸标注 + 红色引导线（含局部放大）
//   05 选中台阶下石板平台：旋转手柄 + 虚线；05b 旋转中的角度标注
//   06 画一条小径（四点 + Enter）：多边形顶点手柄 + 边中点插入手柄 + 平面标签
//   07 表面的选中卡（表面类型下拉 / 顶点选择行）        08 建造面板的新按钮（多边形床 / 禁植区、五种表面）
//   09 工具条：「吸附」「平面符号」开关
// 用法：SHOTS_OUT=dist/verify/shots-2a node scripts/stage2a-shots.mjs   （或 npm run verify:shots-2a）
// 只改内存状态，不调用任何保存接口；截图需要人工查看（无叠影、标签不遮花园、手柄可读、入口 3 秒可见）。

import { mkdirSync } from "node:fs";

import { chromium } from "playwright";

import { cameraProjector, canvasBox, createProbe, enterPlanMode, openWorkbench, readCamera } from "./lib/garden-verify.mjs";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";
const outDir = process.env.SHOTS_OUT || "dist/verify/shots-2a";
mkdirSync(outDir, { recursive: true });

const BED = { x: -3.9, z: -0.55, width: 3.4, depth: 1.9 };
const PLATFORM = { x: 0, z: 2.0, width: 2.25, depth: 1.8 };
const ROTATE_OFFSET_PX = 28;

const browser = await chromium.launch({ headless: true });
const notes = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await openWorkbench(page, baseUrl, { settleMs: 1500 });
  const shot = (name, options = {}) => page.screenshot({ path: `${outDir}/${name}.png`, ...options });
  const { probeAt, head } = createProbe(page);
  const clip = (center, size) => ({ x: Math.max(center.x - size / 2, 0), y: Math.max(center.y - size / 2, 0), width: size, height: size });

  async function dragHold(from, to, steps = 24) {
    await page.mouse.move(from.x, from.y);
    await page.waitForTimeout(80);
    await page.mouse.down();
    await page.waitForTimeout(60);
    for (let step = 1; step <= steps; step += 1) {
      await page.mouse.move(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(150);
  }

  // 01 / 02 平面视角：overlay 与 symbols
  const fit = await enterPlanMode(page);
  await page.locator(".plan-label").first().waitFor({ state: "visible", timeout: 8000 });
  await page.waitForTimeout(300);
  notes.push(`plan: zoom=${fit.zoom} labels=${await page.locator(".plan-label").count()}`);
  await shot("01-plan-overlay");
  await page.getByRole("button", { name: "平面符号" }).click();
  await page.waitForTimeout(400);
  await shot("02-plan-symbols");
  await page.getByRole("button", { name: "平面符号" }).click();
  await page.waitForTimeout(300);

  // 09 工具条开关（局部放大）
  const dock = await page.locator(".scene-view-dock").boundingBox();
  if (dock) await shot("09-toolbar-toggles", { clip: { x: dock.x - 10, y: dock.y - 10, width: dock.width + 20, height: dock.height + 20 } });

  // 03 建造模式选中西侧向阳花床 → 手柄
  await page.getByRole("button", { name: "建造模式" }).click();
  await page.waitForTimeout(300);
  let camera = await readCamera(page);
  let canvas = await canvasBox(page);
  let project = cameraProjector(camera, canvas);
  const bedCenter = project(BED.x, BED.z);
  const bedGrab = await probeAt(bedCenter.x, bedCenter.y);
  notes.push(`bed press: ${JSON.stringify(bedGrab)}`);
  await page.mouse.move(bedCenter.x, bedCenter.y + 140);
  await page.waitForTimeout(250);
  await shot("03-bed-handles");
  await shot("03b-bed-handles-zoom", { clip: clip(bedCenter, 420) });

  // 04 拖东边手柄向东 1m：运动边吸到台阶下石板平台西边 → 尺寸标注 + 引导线（松手前截图）
  const eastHandle = project(BED.x + BED.width / 2, BED.z);
  await dragHold(eastHandle, { x: eastHandle.x + Math.round(camera.zoom), y: eastHandle.y });
  const guides = await page.evaluate(() => window.__garden?.interactionStore?.getState().guides ?? []);
  notes.push(`resize guides: ${JSON.stringify(guides)}, dimension="${await page.evaluate(() => document.querySelector(".drag-dimension")?.textContent)}"`);
  await shot("04-resize-dimension-guide");
  await shot("04b-resize-zoom", { clip: clip({ x: eastHandle.x + 40, y: eastHandle.y }, 480) });
  await page.mouse.up();
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: "撤销" }).click();
  await page.waitForTimeout(250);

  // 05 选中台阶下石板平台：旋转手柄；05b 旋转中的角度标注
  camera = await readCamera(page);
  canvas = await canvasBox(page);
  project = cameraProjector(camera, canvas);
  const platformCenter = project(PLATFORM.x, PLATFORM.z);
  notes.push(`platform press: ${JSON.stringify(await probeAt(platformCenter.x, platformCenter.y))}`);
  await page.mouse.move(platformCenter.x + 200, platformCenter.y + 160);
  await page.waitForTimeout(250);
  await shot("05-platform-rotate-handle", { clip: clip(platformCenter, 520) });
  const radius = (PLATFORM.depth / 2) * camera.zoom + ROTATE_OFFSET_PX;
  const at = (deg) => ({ x: platformCenter.x + radius * Math.cos((deg * Math.PI) / 180), y: platformCenter.y + radius * Math.sin((deg * Math.PI) / 180) });
  await page.mouse.move(at(-90).x, at(-90).y);
  await page.waitForTimeout(80);
  await page.mouse.down();
  await page.waitForTimeout(60);
  for (let step = 1; step <= 24; step += 1) {
    const point = at(-90 + (60 * step) / 24);
    await page.mouse.move(point.x, point.y);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(150);
  notes.push(`rotate label: "${await page.evaluate(() => document.querySelector(".drag-dimension")?.textContent)}"`);
  await shot("05b-platform-rotating", { clip: clip(platformCenter, 520) });
  await page.mouse.up();
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: "撤销" }).click();
  await page.waitForTimeout(250);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);

  // 08 建造面板的新按钮（先截整页，再滚到表面按钮截左栏）
  await shot("08-build-panel");
  const pathButton = page.getByRole("button", { name: "添加小径" });
  await pathButton.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  const leftPanel = await page.locator("aside.studio-left").boundingBox();
  if (leftPanel) await shot("08b-build-panel-surfaces", { clip: { x: leftPanel.x - 4, y: leftPanel.y - 4, width: leftPanel.width + 8, height: Math.min(leftPanel.height + 8, 900 - leftPanel.y) } });

  // 06 画一条小径（下层草坪东侧的空白带：x 1.6..3.6、z 1.9..2.4 —— 内置模板里挡土墙沿种植带止于 z=1.7、
  //    草坪镶边带从 z=2.5 开始）→ 顶点手柄；07 表面的选中卡
  await pathButton.click();
  await page.waitForTimeout(200);
  camera = await readCamera(page);
  canvas = await canvasBox(page);
  project = cameraProjector(camera, canvas);
  for (const [x, z] of [[1.6, 1.9], [3.6, 1.9], [3.6, 2.4], [1.6, 2.4]]) {
    const point = project(x, z);
    await page.mouse.move(point.x, point.y);
    await page.waitForTimeout(60);
    await page.mouse.down();
    await page.waitForTimeout(30);
    await page.mouse.up();
    await page.waitForTimeout(120);
  }
  const preview = project(2.6, 2.15);
  await page.mouse.move(preview.x, preview.y);
  await page.waitForTimeout(150);
  await shot("06-drawing-path", { clip: clip(preview, 520) });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  notes.push(`path drawn: head=${await head()}, status=${await page.locator(".status-pill").textContent()}`);
  await page.mouse.move(preview.x + 260, preview.y + 200);
  await page.waitForTimeout(200);
  await shot("06b-polygon-vertex-handles");
  await shot("06c-polygon-vertex-handles-zoom", { clip: clip(preview, 520) });
  const card = await page.locator(".selection-card").boundingBox();
  if (card) await shot("07-surface-selection-card", { clip: { x: card.x - 4, y: card.y - 4, width: card.width + 8, height: Math.min(card.height + 8, 900 - card.y) } });
  // 选中一个顶点：卡片显示顶点行
  await page.getByRole("button", { name: "选择顶点 2" }).click();
  await page.waitForTimeout(200);
  const card2 = await page.locator(".selection-card").boundingBox();
  if (card2) await shot("07b-surface-card-vertex-row", { clip: { x: card2.x - 4, y: card2.y - 4, width: card2.width + 8, height: Math.min(card2.height + 8, 900 - card2.y) } });
  await page.getByRole("button", { name: "撤销" }).click();
  await page.waitForTimeout(250);

  console.log(notes.join("\n"));
  console.log(`stage2a-shots: screenshots written to ${outDir}`);
} finally {
  await browser.close();
}
