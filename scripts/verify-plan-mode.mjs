// 正交平面模式验收（阶段 1 第 6 项，设计文档 03 §C5）
//
// 在运行中的工作台里（需要 go run ./cmd/server 与 npm run dev）：
//   1. 进入「俯视视角」→ data-camera.kind === "orthographic"，用 zoom/target 反算花园投影矩形，
//      断言它完整落在左栏右缘 / 右栏左缘 / 顶部浮层下缘 / 底部工具条上缘之间；矩形内四角采样
//      不是纸底色，矩形外 0.55m 处是纸底色（≈#eef1ea）。
//      栅栏前一排常绿灌木（z=-3.5）在正上方也要有足迹：株心采样与株间床面采样不同色。
//   2. 先在左栏选中灌木月季，再在空白草坪左键拖 200px：仍是 top/orthographic、target.x 变化≈ −200/zoom（±10%）、
//      data-scene-signature 不变（没有对象被移动）、之前采样的草坪像素随之右移 200px、选中不丢；
//      原地点一下空白草坪才清除选中。
//   3. 滚轮 → zoom 变化且在 [fit×0.5, fit×6] 内；点「适应花园」→ 回到 fit。
//   4. 切「环绕视角」→ kind=perspective，右栏恢复；空白左拖后 target 不变而 position 变（旋转恢复）；
//      随后切右栏页签、收起 / 展开左栏，data-camera 不变（UI 变化不能把转过的相机拉回预设）。
// 用法：GARDEN_VERIFY_URL=http://127.0.0.1:5173/ GARDEN_VERIFY_OUT=/tmp/garden-plan-verify node scripts/verify-plan-mode.mjs
// 只改内存中的相机状态，不调用任何保存接口。

import { mkdirSync, readFileSync } from "node:fs";

import { chromium } from "playwright";
import { PNG } from "pngjs";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";
const outDir = process.env.GARDEN_VERIFY_OUT || "/tmp/garden-plan-verify";
// 内置模板尺寸（fixtures.createBuiltinTemplate）；换模板验收时用环境变量覆盖。
const GARDEN_W = Number(process.env.GARDEN_VERIFY_WIDTH_M || 12.8);
const GARDEN_D = Number(process.env.GARDEN_VERIFY_DEPTH_M || 8.6);
const PAPER = [0xee, 0xf1, 0xea];
// 与 src/features/design-workbench/layout/useOverlayInsets.js 的 OVERLAY_SIDE_SLACK_PX 保持一致。
const SIDE_SLACK_PX = 24;

mkdirSync(outDir, { recursive: true });

function assert(condition, message) {
  if (!condition) throw new Error(`verify-plan-mode: ${message}`);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// 5×5 像素块的逐通道中值：避开网格线与抗锯齿边缘。
function samplePatch(png, x, y, radius = 2) {
  const channels = [[], [], []];
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const px = Math.round(x + dx);
      const py = Math.round(y + dy);
      if (px < 0 || py < 0 || px >= png.width || py >= png.height) continue;
      const idx = (png.width * py + px) << 2;
      channels[0].push(png.data[idx]);
      channels[1].push(png.data[idx + 1]);
      channels[2].push(png.data[idx + 2]);
    }
  }
  return channels.map(median);
}

function colorDistance(a, b) {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

function hex(rgb) {
  return `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

async function screenshot(page, name) {
  const path = `${outDir}/${name}.png`;
  await page.screenshot({ path });
  return { path, png: PNG.sync.read(readFileSync(path)) };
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
  const readView = () => scene.getAttribute("data-view");
  const box = async (selector) => page.locator(selector).first().boundingBox();
  const waitForCamera = (kind) =>
    page.waitForFunction(
      (expected) => {
        const raw = document.querySelector(".scene-panel")?.dataset.camera;
        return Boolean(raw) && JSON.parse(raw).kind === expected;
      },
      kind,
      { timeout: 10000 }
    );

  // —— 1. 进入 plan：正交相机、整园落在自由矩形内 ——
  await page.getByRole("button", { name: "俯视视角" }).click();
  await page.waitForSelector('.scene-panel[data-view="top"]', { timeout: 10000 });
  await waitForCamera("orthographic");
  await page.waitForTimeout(600);
  const fit = await readCamera();
  assert(fit.kind === "orthographic", `expected orthographic camera, got ${JSON.stringify(fit)}`);
  assert(await page.locator("main.studio-shell.plan-mode").count() === 1, "main.studio-shell should carry plan-mode");
  assert(await page.locator("aside.studio-right.collapsed").count() === 1, "right panel should auto-collapse in plan mode");
  assert(await page.getByRole("button", { name: "适应花园" }).count() === 1, "适应花园 button missing in plan mode");

  const canvas = await box(".scene-panel canvas");
  const toScreen = (x, z) => ({
    x: canvas.x + canvas.width / 2 + (x - fit.target[0]) * fit.zoom,
    y: canvas.y + canvas.height / 2 + (z - fit.target[2]) * fit.zoom
  });
  const nw = toScreen(-GARDEN_W / 2, -GARDEN_D / 2);
  const se = toScreen(GARDEN_W / 2, GARDEN_D / 2);
  const garden = { left: nw.x, top: nw.y, right: se.x, bottom: se.y };

  const leftPanel = await box("aside.studio-left");
  const rightPanel = await box("aside.studio-right");
  const topbar = await box(".studio-topbar");
  const modeToggle = await box(".mode-toggle");
  const dock = await box(".scene-view-dock");
  const topEdge = Math.max(topbar.y + topbar.height, modeToggle.y + modeToggle.height);
  // 与 useOverlayInsets.computeInsets 同一规则：侧栏下缘落在顶部浮层带内（不超过 OVERLAY_SIDE_SLACK_PX）
  // 时不算遮挡 —— 收起的右栏只剩一排页签，比模式切换条低几个像素，花园顶边（含 1m 留白）远在其下。
  const blocksSide = (panel) => Boolean(panel) && panel.width > 0 && panel.height > 0 && panel.y + panel.height > topEdge + SIDE_SLACK_PX;
  const free = {
    left: blocksSide(leftPanel) ? leftPanel.x + leftPanel.width : canvas.x,
    right: blocksSide(rightPanel) ? rightPanel.x : canvas.x + canvas.width,
    top: topEdge,
    bottom: dock.y
  };
  const tolerance = 1;
  assert(garden.left >= free.left - tolerance, `garden left ${garden.left.toFixed(1)} is under the left panel (${free.left.toFixed(1)})`);
  assert(garden.right <= free.right + tolerance, `garden right ${garden.right.toFixed(1)} exceeds free rect (${free.right.toFixed(1)})`);
  assert(garden.top >= free.top - tolerance, `garden top ${garden.top.toFixed(1)} is under the top overlays (${free.top.toFixed(1)})`);
  assert(garden.bottom <= free.bottom + tolerance, `garden bottom ${garden.bottom.toFixed(1)} is under the toolbar (${free.bottom.toFixed(1)})`);

  const shot1 = await screenshot(page, "plan-fit");
  const insetM = 0.6;
  const insideCorners = [
    toScreen(-GARDEN_W / 2 + insetM, -GARDEN_D / 2 + insetM),
    toScreen(GARDEN_W / 2 - insetM, -GARDEN_D / 2 + insetM),
    toScreen(-GARDEN_W / 2 + insetM, GARDEN_D / 2 - insetM),
    toScreen(GARDEN_W / 2 - insetM, GARDEN_D / 2 - insetM)
  ];
  const outsideM = 0.55;
  const outsidePoints = [
    toScreen(-GARDEN_W / 2 - outsideM, 0),
    toScreen(GARDEN_W / 2 + outsideM, 0),
    toScreen(0, -GARDEN_D / 2 - outsideM),
    toScreen(0, GARDEN_D / 2 + outsideM)
  ];
  for (const point of insideCorners) {
    const rgb = samplePatch(shot1.png, point.x, point.y);
    assert(colorDistance(rgb, PAPER) > 24, `inside corner (${point.x.toFixed(0)},${point.y.toFixed(0)}) looks like paper: ${hex(rgb)}`);
  }
  for (const point of outsidePoints) {
    const rgb = samplePatch(shot1.png, point.x, point.y);
    assert(colorDistance(rgb, PAPER) <= 18, `outside point (${point.x.toFixed(0)},${point.y.toFixed(0)}) is not paper: ${hex(rgb)}`);
  }
  const swCorner = insideCorners[2];
  const swColor = samplePatch(shot1.png, swCorner.x, swCorner.y);
  console.log(`plan fit: zoom=${fit.zoom} target=${JSON.stringify(fit.target)} garden=${Math.round(garden.right - garden.left)}x${Math.round(garden.bottom - garden.top)}px free=[${Math.round(free.left)},${Math.round(free.top)}]-[${Math.round(free.right)},${Math.round(free.bottom)}] screenshot=${shot1.path}`);

  // —— 1b. 常绿灌木行（默认设计 z=-3.5，跳过李子树冠下的 x=0）在正上方有足迹：
  //        株心（z=-3.45，避开 z∈[-3.675,-3.525] 的栅栏）与同一床面上的株间点不同色 ——
  const evergreenXs = [-5.4, -4, -2.5, 1.5, 3, 4.3, 5.6];
  const evergreenVisible = evergreenXs.filter((x) => {
    const body = toScreen(x, -3.45);
    const gap = toScreen(x + 0.7 <= 5.9 ? x + 0.7 : x - 0.65, -3.45);
    return colorDistance(samplePatch(shot1.png, body.x, body.y), samplePatch(shot1.png, gap.x, gap.y)) > 30;
  });
  assert(evergreenVisible.length >= 5, `evergreen row has no top-down footprint: only ${evergreenVisible.length}/${evergreenXs.length} specimens differ from the bed between them`);
  console.log(`plan evergreens: ${evergreenVisible.length}/${evergreenXs.length} specimens visible from above`);

  // —— 2. 选中一株植物后在空白草坪左键拖 200px：平移，不旋转，不动对象，不丢选中 ——
  await page.getByRole("button", { name: "选择灌木月季" }).click();
  await page.waitForTimeout(200);
  assert((await page.locator(".selection-card").count()) === 1, "selecting 灌木月季 from the plant panel should show the selection card");
  const signatureBefore = await readSignature();
  const panStart = toScreen(-3.0, 2.35); // 下层草坪：远离观赏草带（z=3.2）与挡土墙沿种植带（z≤1.7）
  const panPx = 200;
  await page.mouse.move(panStart.x, panStart.y);
  await page.mouse.down();
  await page.waitForTimeout(40);
  assert((await scene.getAttribute("data-dragging")) === "false", "pointer down on empty lawn should not start an object drag");
  for (let step = 1; step <= 20; step += 1) {
    await page.mouse.move(panStart.x + (panPx * step) / 20, panStart.y);
    await page.waitForTimeout(12);
  }
  await page.mouse.up();
  await page.waitForTimeout(400);
  const afterPan = await readCamera();
  assert((await readView()) === "top", "view should stay top after panning");
  assert(afterPan.kind === "orthographic", "camera should stay orthographic after panning");
  const expectedDx = -panPx / fit.zoom;
  const actualDx = afterPan.target[0] - fit.target[0];
  assert(Math.abs(actualDx - expectedDx) <= Math.abs(expectedDx) * 0.1, `pan moved target.x by ${actualDx.toFixed(3)}m, expected ${expectedDx.toFixed(3)}m`);
  assert(Math.abs(afterPan.target[2] - fit.target[2]) <= Math.abs(expectedDx) * 0.1, `horizontal pan should not move target.z (${afterPan.target[2]} vs ${fit.target[2]})`);
  assert(Math.abs(afterPan.zoom - fit.zoom) < 0.01, "pan should not change zoom");
  assert((await readSignature()) === signatureBefore, "panning on empty lawn must not move any object");
  const shot2 = await screenshot(page, "plan-pan");
  const shifted = samplePatch(shot2.png, swCorner.x + panPx, swCorner.y);
  assert(colorDistance(shifted, swColor) <= 20, `lawn pixel did not follow the pan: ${hex(swColor)} → ${hex(shifted)}`);
  assert((await page.locator(".selection-card").count()) === 1, "panning on the empty lawn must not clear the selection");
  // 原地点一下同一块草坪（随平移右移了 200px）：这才是点空
  await page.mouse.click(panStart.x + panPx, panStart.y);
  await page.waitForTimeout(250);
  assert((await page.locator(".selection-card").count()) === 0, "a plain click on the empty lawn should clear the selection");
  assert((await readSignature()) === signatureBefore, "clicking the empty lawn must not move any object");
  console.log(`plan pan: target.x ${fit.target[0]} → ${afterPan.target[0]} (expected Δ≈${expectedDx.toFixed(3)}), signature unchanged, selection kept through pan and cleared by a plain click, screenshot=${shot2.path}`);

  // —— 3. 滚轮缩放在界内；「适应花园」回到 fit ——
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
  await page.mouse.wheel(0, -240);
  await page.waitForTimeout(400);
  const zoomed = await readCamera();
  assert(Math.abs(zoomed.zoom - fit.zoom) > 0.5, `wheel should change zoom (still ${zoomed.zoom})`);
  assert(zoomed.zoom >= fit.zoom * 0.5 - 0.01 && zoomed.zoom <= fit.zoom * 6 + 0.01, `zoom ${zoomed.zoom} outside [${fit.zoom * 0.5}, ${fit.zoom * 6}]`);
  await page.mouse.wheel(0, 2400);
  await page.waitForTimeout(400);
  const zoomedOut = await readCamera();
  assert(zoomedOut.zoom >= fit.zoom * 0.5 - 0.01, `zoom-out should be clamped at fit×0.5, got ${zoomedOut.zoom}`);
  await page.getByRole("button", { name: "适应花园" }).click();
  await page.waitForTimeout(400);
  const refit = await readCamera();
  assert(Math.abs(refit.zoom - fit.zoom) < 0.01, `适应花园 should restore zoom ${fit.zoom}, got ${refit.zoom}`);
  assert(Math.abs(refit.target[0] - fit.target[0]) < 0.01 && Math.abs(refit.target[2] - fit.target[2]) < 0.01, `适应花园 should restore target ${JSON.stringify(fit.target)}, got ${JSON.stringify(refit.target)}`);
  console.log(`plan zoom: wheel → ${zoomed.zoom}, clamped out → ${zoomedOut.zoom}, 适应花园 → ${refit.zoom}`);

  // —— 4. 回到环绕视角：透视相机、右栏恢复、空白左拖是旋转 ——
  await page.getByRole("button", { name: "环绕视角" }).click();
  await page.waitForSelector('.scene-panel[data-view="orbit"]', { timeout: 10000 });
  await waitForCamera("perspective");
  await page.waitForTimeout(600);
  const orbit = await readCamera();
  assert(orbit.kind === "perspective", `expected perspective camera, got ${JSON.stringify(orbit)}`);
  assert(await page.locator("main.studio-shell.plan-mode").count() === 0, "plan-mode class should be removed");
  assert(await page.locator("aside.studio-right.collapsed").count() === 0, "right panel should be restored after leaving plan mode");
  assert(await page.getByRole("button", { name: "适应花园" }).count() === 0, "适应花园 should disappear outside plan mode");

  // 找一个按下不会抓到对象的空白点（植物会开始拖拽）
  const orbitSignature = await readSignature();
  let start = null;
  const candidates = [
    [canvas.x + canvas.width * 0.5, canvas.y + canvas.height * 0.88],
    [canvas.x + canvas.width * 0.42, canvas.y + canvas.height * 0.8],
    [canvas.x + canvas.width * 0.6, canvas.y + canvas.height * 0.8],
    [canvas.x + canvas.width * 0.5, canvas.y + canvas.height * 0.25]
  ];
  for (const [x, y] of candidates) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(40);
    const dragging = await scene.getAttribute("data-dragging");
    if (dragging === "false") {
      start = { x, y };
      break;
    }
    await page.mouse.up();
    await page.waitForTimeout(80);
  }
  assert(start, "could not find an empty spot to rotate the orbit camera");
  for (let step = 1; step <= 20; step += 1) {
    await page.mouse.move(start.x + (160 * step) / 20, start.y);
    await page.waitForTimeout(12);
  }
  await page.mouse.up();
  await page.waitForTimeout(500);
  const rotated = await readCamera();
  assert(rotated.kind === "perspective", "camera should stay perspective");
  const targetMoved = Math.hypot(rotated.target[0] - orbit.target[0], rotated.target[1] - orbit.target[1], rotated.target[2] - orbit.target[2]);
  const positionMoved = Math.hypot(rotated.position[0] - orbit.position[0], rotated.position[1] - orbit.position[1], rotated.position[2] - orbit.position[2]);
  assert(targetMoved < 0.02, `orbit left-drag should rotate, but target moved ${targetMoved.toFixed(3)}m`);
  assert(positionMoved > 0.2, `orbit left-drag should move the camera position (moved ${positionMoved.toFixed(3)}m)`);
  assert((await readSignature()) === orbitSignature, "orbit rotate must not move any object");
  const shot3 = await screenshot(page, "orbit-restored");
  console.log(`orbit restored: position moved ${positionMoved.toFixed(2)}m, target moved ${targetMoved.toFixed(3)}m, screenshot=${shot3.path}`);

  // —— 4b. UI 变化（右栏页签、左栏开合）不能把转过的环绕相机拉回预设 ——
  const rotatedRaw = await scene.getAttribute("data-camera");
  await page.getByRole("button", { name: "版本", exact: true }).click();
  await page.waitForTimeout(300);
  assert((await scene.getAttribute("data-camera")) === rotatedRaw, `switching a right-panel tab reset the orbit camera: ${rotatedRaw} → ${await scene.getAttribute("data-camera")}`);
  await page.getByRole("button", { name: "收起左侧面板" }).click();
  await page.waitForTimeout(400);
  assert((await scene.getAttribute("data-camera")) === rotatedRaw, `collapsing the left panel reset the orbit camera: ${rotatedRaw} → ${await scene.getAttribute("data-camera")}`);
  await page.getByRole("button", { name: "展开左侧面板" }).click();
  await page.waitForTimeout(400);
  assert((await scene.getAttribute("data-camera")) === rotatedRaw, `expanding the left panel reset the orbit camera: ${rotatedRaw} → ${await scene.getAttribute("data-camera")}`);
  console.log("orbit camera survives right-tab switch and left-panel toggle");

  console.log("verify-plan-mode: 正交拟合、常绿足迹、平移不旋转且不丢选中、缩放界内、适应花园、回到透视、UI 变化不重置相机 全部通过");
} finally {
  await browser.close();
}
