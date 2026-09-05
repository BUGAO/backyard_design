// 浏览器验收脚本共用的辅助函数（Playwright + pngjs）。
//
// 由 scripts/verify-plan-mode.mjs 与 scripts/drag-accuracy-probe.mjs 抽出，供 verify-plan-editing.mjs / stage2a-shots.mjs
// 复用，三处只保留一份实现：
//   - 像素采样：samplePatch（5×5 逐通道中值）、colorDistance、hex、PAPER（plan 模式纸底色）；
//   - 工作台装载与平面模式：openWorkbench、enterPlanMode、readCamera、cameraProjector（世界 (x, z) → 屏幕像素）；
//   - 平面拟合断言：assertPlanFit（整园落在未被面板遮挡的自由矩形内 + 矩形内外采样）、assertEvergreenFootprints
//     （栅栏前常绿灌木行在正上方有足迹）—— 与 verify-plan-mode 步骤 1 / 1b 同一套规则；
//   - 探测：createProbe(page) → { sig, head, field, probeAt, findByHead, range, marker, clearMarker }
//     （按下 45ms 后读 data-dragging 与选中卡标题，再松开），与 drag-accuracy-probe 逐字同一时序。
// 不调用任何保存接口。

import { readFileSync } from "node:fs";

import { PNG } from "pngjs";

// plan 模式的纸底色（Environment.jsx 的 color attach="background"）。
export const PAPER = [0xee, 0xf1, 0xea];
// 与 src/features/design-workbench/layout/useOverlayInsets.js 的 OVERLAY_SIDE_SLACK_PX 保持一致。
export const SIDE_SLACK_PX = 24;
// 内置模板尺寸（fixtures.createBuiltinTemplate）；换模板验收时用环境变量覆盖。
export const GARDEN_W = Number(process.env.GARDEN_VERIFY_WIDTH_M || 12.8);
export const GARDEN_D = Number(process.env.GARDEN_VERIFY_DEPTH_M || 8.6);

export function makeAssert(scriptName) {
  return function assert(condition, message) {
    if (!condition) throw new Error(`${scriptName}: ${message}`);
  };
}

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// 5×5 像素块的逐通道中值：避开网格线与抗锯齿边缘。
export function samplePatch(png, x, y, radius = 2) {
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

export function colorDistance(a, b) {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

export function hex(rgb) {
  return `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

// 截图并解码：{ path, png }。
export async function screenshotPng(page, path, options = {}) {
  await page.screenshot({ path, ...options });
  return { path, png: PNG.sync.read(readFileSync(path)) };
}

// 打开工作台并等到状态丸「就绪」+ 场景 canvas 出现，再静置 settleMs 让首帧渲染完成。
export async function openWorkbench(page, baseUrl, { settleMs = 1200 } = {}) {
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "花境设计工作台" }).waitFor({ state: "visible", timeout: 10000 });
  await page.waitForSelector(".scene-panel canvas", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector(".status-pill")?.textContent === "就绪", null, { timeout: 20000 });
  await page.waitForTimeout(settleMs);
}

export async function readCamera(page) {
  return page.evaluate(() => JSON.parse(document.querySelector(".scene-panel")?.dataset.camera || "null"));
}

export function waitForCamera(page, kind) {
  return page.waitForFunction(
    (expected) => {
      const raw = document.querySelector(".scene-panel")?.dataset.camera;
      return Boolean(raw) && JSON.parse(raw).kind === expected;
    },
    kind,
    { timeout: 10000 }
  );
}

// 点「俯视视角」进入正交平面模式；返回拟合后的相机快照（zoom = 像素/米，target = 注视点）。
export async function enterPlanMode(page, { settleMs = 600 } = {}) {
  await page.getByRole("button", { name: "俯视视角" }).click();
  await page.waitForSelector('.scene-panel[data-view="top"]', { timeout: 10000 });
  await waitForCamera(page, "orthographic");
  await page.waitForTimeout(settleMs);
  return readCamera(page);
}

export function canvasBox(page) {
  return page.locator(".scene-panel canvas").first().boundingBox();
}

// 正交平面相机：世界 (x, z) → 屏幕像素（up = −Z：屏幕下方 = 世界 +Z）。
export function cameraProjector(camera, canvas) {
  return (x, z) => ({
    x: canvas.x + canvas.width / 2 + (x - camera.target[0]) * camera.zoom,
    y: canvas.y + canvas.height / 2 + (z - camera.target[2]) * camera.zoom
  });
}

// 未被面板遮挡的自由矩形（与 useOverlayInsets.computeInsets 同一规则：侧栏下缘落在顶部浮层带内不算遮挡）。
export async function freeRect(page) {
  const box = async (selector) => page.locator(selector).first().boundingBox();
  const canvas = await box(".scene-panel canvas");
  const leftPanel = await box("aside.studio-left");
  const rightPanel = await box("aside.studio-right");
  const topbar = await box(".studio-topbar");
  const modeToggle = await box(".mode-toggle");
  const dock = await box(".scene-view-dock");
  const topEdge = Math.max(topbar.y + topbar.height, modeToggle.y + modeToggle.height);
  const blocksSide = (panel) => Boolean(panel) && panel.width > 0 && panel.height > 0 && panel.y + panel.height > topEdge + SIDE_SLACK_PX;
  return {
    left: blocksSide(leftPanel) ? leftPanel.x + leftPanel.width : canvas.x,
    right: blocksSide(rightPanel) ? rightPanel.x : canvas.x + canvas.width,
    top: topEdge,
    bottom: dock.y
  };
}

// 平面拟合断言：花园投影矩形完整落在自由矩形内；矩形内四角（内缩 0.6m）不是纸底色，矩形外 0.55m 处是纸底色。
// 返回 { garden, free, swCorner, swColor }（swCorner / swColor 供平移后的像素跟随断言）。
export async function assertPlanFit({ page, camera, project, png, assert, gardenW = GARDEN_W, gardenD = GARDEN_D, tolerance = 1 }) {
  assert(camera.kind === "orthographic", `expected orthographic camera, got ${JSON.stringify(camera)}`);
  const nw = project(-gardenW / 2, -gardenD / 2);
  const se = project(gardenW / 2, gardenD / 2);
  const garden = { left: nw.x, top: nw.y, right: se.x, bottom: se.y };
  const free = await freeRect(page);
  assert(garden.left >= free.left - tolerance, `garden left ${garden.left.toFixed(1)} is under the left panel (${free.left.toFixed(1)})`);
  assert(garden.right <= free.right + tolerance, `garden right ${garden.right.toFixed(1)} exceeds free rect (${free.right.toFixed(1)})`);
  assert(garden.top >= free.top - tolerance, `garden top ${garden.top.toFixed(1)} is under the top overlays (${free.top.toFixed(1)})`);
  assert(garden.bottom <= free.bottom + tolerance, `garden bottom ${garden.bottom.toFixed(1)} is under the toolbar (${free.bottom.toFixed(1)})`);

  const insetM = 0.6;
  const insideCorners = [
    project(-gardenW / 2 + insetM, -gardenD / 2 + insetM),
    project(gardenW / 2 - insetM, -gardenD / 2 + insetM),
    project(-gardenW / 2 + insetM, gardenD / 2 - insetM),
    project(gardenW / 2 - insetM, gardenD / 2 - insetM)
  ];
  const outsideM = 0.55;
  const outsidePoints = [
    project(-gardenW / 2 - outsideM, 0),
    project(gardenW / 2 + outsideM, 0),
    project(0, -gardenD / 2 - outsideM),
    project(0, gardenD / 2 + outsideM)
  ];
  for (const point of insideCorners) {
    const rgb = samplePatch(png, point.x, point.y);
    assert(colorDistance(rgb, PAPER) > 24, `inside corner (${point.x.toFixed(0)},${point.y.toFixed(0)}) looks like paper: ${hex(rgb)}`);
  }
  for (const point of outsidePoints) {
    const rgb = samplePatch(png, point.x, point.y);
    assert(colorDistance(rgb, PAPER) <= 18, `outside point (${point.x.toFixed(0)},${point.y.toFixed(0)}) is not paper: ${hex(rgb)}`);
  }
  const swCorner = insideCorners[2];
  return { garden, free, swCorner, swColor: samplePatch(png, swCorner.x, swCorner.y) };
}

// 常绿灌木行（默认设计 z=-3.5，跳过李子树冠下的 x=0）在正上方有足迹：株心（z=-3.45，避开 z∈[-3.675,-3.525] 的栅栏）
// 与同一床面上的株间点不同色；至少 minVisible 株可见。返回可见株数。
export const EVERGREEN_XS = [-5.4, -4, -2.5, 1.5, 3, 4.3, 5.6];
export function assertEvergreenFootprints({ png, project, assert, minVisible = 5 }) {
  const visible = EVERGREEN_XS.filter((x) => {
    const body = project(x, -3.45);
    const gap = project(x + 0.7 <= 5.9 ? x + 0.7 : x - 0.65, -3.45);
    return colorDistance(samplePatch(png, body.x, body.y), samplePatch(png, gap.x, gap.y)) > 30;
  });
  assert(visible.length >= minVisible, `evergreen row has no top-down footprint: only ${visible.length}/${EVERGREEN_XS.length} specimens differ from the bed between them`);
  return visible.length;
}

// 探测工具：按下 → 45ms 后读 data-dragging 与选中卡标题 → 松开（不移动，不产生历史）。
export function createProbe(page) {
  const sig = () => page.evaluate(() => document.querySelector(".scene-panel").dataset.sceneSignature);
  const head = () => page.evaluate(() => document.querySelector(".selection-card .card-head")?.textContent?.trim() || null);
  const field = (label) =>
    page.evaluate((label) => {
      const input = document.querySelector(`.selection-card input[aria-label="${label}"]`);
      return input ? Number(input.value) : null;
    }, label);
  const marker = (x, y, label) =>
    page.evaluate(
      ([x, y, label]) => {
        let d = document.getElementById("probe-marker");
        if (!d) {
          d = document.createElement("div");
          d.id = "probe-marker";
          document.body.appendChild(d);
        }
        d.style.cssText = `position:fixed;left:${x - 9}px;top:${y - 9}px;width:18px;height:18px;border:3px solid red;border-radius:50%;z-index:9999;pointer-events:none;box-shadow:0 0 0 2px white`;
        let t = document.getElementById("probe-label");
        if (!t) {
          t = document.createElement("div");
          t.id = "probe-label";
          document.body.appendChild(t);
        }
        t.textContent = label;
        t.style.cssText = `position:fixed;left:${x + 14}px;top:${y - 10}px;background:red;color:#fff;font:bold 14px sans-serif;padding:2px 6px;z-index:9999;pointer-events:none`;
      },
      [x, y, label]
    );
  const clearMarker = () =>
    page.evaluate(() => {
      document.getElementById("probe-marker")?.remove();
      document.getElementById("probe-label")?.remove();
    });
  async function probeAt(x, y) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(45);
    const d = await page.evaluate(() => document.querySelector(".scene-panel").dataset.dragging);
    const h = await head();
    await page.mouse.up();
    await page.waitForTimeout(30);
    return { dragging: d, head: h };
  }
  // 在矩形区域内逐点按下，找到第一个抓到「名字含 label」对象的屏幕点（xs 可以倒序，用来偏好某一侧）。
  async function findByHead(label, { xs, ys }) {
    for (const y of ys) {
      for (const x of xs) {
        const r = await probeAt(x, y);
        if (r.dragging === "true" && (r.head || "").includes(label)) return { x, y, head: r.head };
      }
    }
    return null;
  }
  const range = (from, to, step) => {
    const out = [];
    if (step > 0) for (let v = from; v <= to; v += step) out.push(v);
    else for (let v = from; v >= to; v += step) out.push(v);
    return out;
  };
  return { sig, head, field, probeAt, findByHead, range, marker, clearMarker };
}

// 解析 data-scene-signature 的植物段：{ plantId: { color, count, enabled, x, z, specimens: [{ id, x, z }] } }。
// 植物段格式（GardenScene.jsx）：`${plantId}:${color}:${count}:${enabled}:${x}:${z}:${id:x:z,…}|${plantId}:${x}:${z}`。
export function parsePlants(signature) {
  const plants = {};
  const segment = (signature || "").split("§")[0] || "";
  for (const part of segment.split("|")) {
    const fields = part.split(":");
    if (fields.length < 7) continue;
    const [plantId, color, count, enabled, x, z, ...rest] = fields;
    const specimens = rest
      .join(":")
      .split(",")
      .filter(Boolean)
      .map((item) => {
        const [id, sx, sz] = item.split(":");
        return { id, x: Number(sx), z: Number(sz) };
      })
      .filter((specimen) => Number.isFinite(specimen.x) && Number.isFinite(specimen.z));
    plants[plantId] = { color, count: Number(count), enabled: enabled === "true", x: Number(x), z: Number(z), specimens };
  }
  return plants;
}
