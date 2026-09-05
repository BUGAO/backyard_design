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
// 像素采样 / 拟合断言 / 相机读取等辅助函数在 scripts/lib/garden-verify.mjs（与 verify-plan-editing 共用）。

import { mkdirSync } from "node:fs";

import { chromium } from "playwright";

import {
  assertEvergreenFootprints,
  assertPlanFit,
  cameraProjector,
  canvasBox,
  colorDistance,
  enterPlanMode,
  hex,
  makeAssert,
  openWorkbench,
  readCamera as readCameraOf,
  samplePatch,
  screenshotPng,
  waitForCamera
} from "./lib/garden-verify.mjs";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";
const outDir = process.env.GARDEN_VERIFY_OUT || "/tmp/garden-plan-verify";

mkdirSync(outDir, { recursive: true });

const assert = makeAssert("verify-plan-mode");
const browser = await chromium.launch({ headless: true });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await openWorkbench(page, baseUrl);

  const scene = page.getByLabel("交互式 3D 花园场景");
  const readCamera = () => readCameraOf(page);
  const readSignature = () => scene.getAttribute("data-scene-signature");
  const readView = () => scene.getAttribute("data-view");
  const screenshot = (name) => screenshotPng(page, `${outDir}/${name}.png`);

  // —— 1. 进入 plan：正交相机、整园落在自由矩形内 ——
  const fit = await enterPlanMode(page);
  assert(fit.kind === "orthographic", `expected orthographic camera, got ${JSON.stringify(fit)}`);
  assert(await page.locator("main.studio-shell.plan-mode").count() === 1, "main.studio-shell should carry plan-mode");
  assert(await page.locator("aside.studio-right.collapsed").count() === 1, "right panel should auto-collapse in plan mode");
  assert(await page.getByRole("button", { name: "适应花园" }).count() === 1, "适应花园 button missing in plan mode");

  const canvas = await canvasBox(page);
  const toScreen = cameraProjector(fit, canvas);
  const shot1 = await screenshot("plan-fit");
  const { garden, free, swCorner, swColor } = await assertPlanFit({ page, camera: fit, project: toScreen, png: shot1.png, assert });
  console.log(`plan fit: zoom=${fit.zoom} target=${JSON.stringify(fit.target)} garden=${Math.round(garden.right - garden.left)}x${Math.round(garden.bottom - garden.top)}px free=[${Math.round(free.left)},${Math.round(free.top)}]-[${Math.round(free.right)},${Math.round(free.bottom)}] screenshot=${shot1.path}`);

  // —— 1b. 常绿灌木行（默认设计 z=-3.5，跳过李子树冠下的 x=0）在正上方有足迹 ——
  const evergreenVisible = assertEvergreenFootprints({ png: shot1.png, project: toScreen, assert });
  console.log(`plan evergreens: ${evergreenVisible}/7 specimens visible from above`);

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
  const shot2 = await screenshot("plan-pan");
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
  await waitForCamera(page, "perspective");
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
  const shot3 = await screenshot("orbit-restored");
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
