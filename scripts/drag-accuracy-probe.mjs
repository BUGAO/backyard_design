// 拖拽落点探测（2026-09-01 可用性审查的验收工具）
//
// 用真实鼠标事件（30 步插值）在运行中的工作台里拖拽植物，记录：
//   - 数据层坐标变化（读取 .scene-panel 的 data-scene-signature）
//   - 松手后同一屏幕位置再按下能否抓到同一对象（"是否跟手"）
//   - 带红圈指针标记的截图（输出到 PROBE_OUT，默认 dist/drag-probe）
// 用法：先启动 go run ./cmd/server 与 npm run dev，然后
//   node scripts/drag-accuracy-probe.mjs        （或 npm run probe:drag）
// 像素坐标假定 data/garden.db 里保存的设计与 1440×900 视口。
//
// 阶段 1 验收标准（不满足时进程以非零退出）：
//   - C 与 T1 两个跨高差用例的 underCursorAfter.dragging 必须为 "true"；
//   - E（初始状态抓绣球花头顶部平移 150px）松手后同一点仍抓到绣球（抓取偏移），点「撤销」回到初始签名；
//   - F（建造模式拖台地 30 步）落点序列沿拖拽方向单调、无回跳；
//   - G（撤销 F 回到干净布局后进入平面模式再拖台地 30 步）落点单调，且 data-camera 的 zoom 全程不变
//     （拖拽第一帧置脏挂出提示条，不能因此重新拟合相机）。
// 注意：探测只改内存状态，不调用任何保存接口。

import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
const S = process.env.PROBE_OUT || "dist/drag-probe"; mkdirSync(S, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://127.0.0.1:5173/");
await page.waitForSelector(".scene-panel canvas");
await page.waitForFunction(() => document.querySelector(".status-pill")?.textContent === "就绪", null, { timeout: 20000 });
await page.waitForTimeout(2500);
const results = {};
const sig = () => page.evaluate(() => document.querySelector(".scene-panel").dataset.sceneSignature);
const head = () => page.evaluate(() => document.querySelector(".selection-card .card-head")?.textContent?.trim() || null);
const field = (label) => page.evaluate((label) => {
  const input = document.querySelector(`.selection-card input[aria-label="${label}"]`);
  return input ? Number(input.value) : null;
}, label);
const marker = (x, y, label) => page.evaluate(([x, y, label]) => {
  let d = document.getElementById("probe-marker"); if (!d) { d = document.createElement("div"); d.id = "probe-marker"; document.body.appendChild(d); }
  d.style.cssText = `position:fixed;left:${x - 9}px;top:${y - 9}px;width:18px;height:18px;border:3px solid red;border-radius:50%;z-index:9999;pointer-events:none;box-shadow:0 0 0 2px white`;
  let t = document.getElementById("probe-label"); if (!t) { t = document.createElement("div"); t.id = "probe-label"; document.body.appendChild(t); }
  t.textContent = label; t.style.cssText = `position:fixed;left:${x + 14}px;top:${y - 10}px;background:red;color:#fff;font:bold 14px sans-serif;padding:2px 6px;z-index:9999;pointer-events:none`;
}, [x, y, label]);
const clearMarker = () => page.evaluate(() => { document.getElementById("probe-marker")?.remove(); document.getElementById("probe-label")?.remove(); });
function diffSig(a, b) { const pa = a.split(/[|,§]/), pb = b.split(/[|,§]/); const out = []; for (let i = 0; i < Math.max(pa.length, pb.length); i++) if (pa[i] !== pb[i]) out.push(`${pa[i]} -> ${pb[i]}`); return out; }
async function probeAt(x, y) { await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(45); const d = await page.evaluate(() => document.querySelector(".scene-panel").dataset.dragging); const h = await head(); await page.mouse.up(); await page.waitForTimeout(30); return { dragging: d, head: h }; }
// 在矩形区域内逐点按下，找到第一个抓到「名字含 label」对象的屏幕点（xs 可以倒序，用来偏好某一侧）。
async function findByHead(label, { xs, ys }) {
  for (const y of ys) for (const x of xs) { const r = await probeAt(x, y); if (r.dragging === "true" && (r.head || "").includes(label)) return { x, y, head: r.head }; }
  return null;
}
const range = (from, to, step) => { const out = []; if (step > 0) for (let v = from; v <= to; v += step) out.push(v); else for (let v = from; v >= to; v += step) out.push(v); return out; };
async function drag(name, x, y, tx, ty, steps = 30, shot, { onStep } = {}) {
  const key = name.split(" ")[0];
  const before = await sig();
  await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(40);
  const grabbed = await head();
  const trace = [];
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x + (tx - x) * i / steps, y + (ty - y) * i / steps);
    await page.waitForTimeout(onStep ? 40 : 12);
    if (onStep) trace.push(await onStep());
  }
  await page.waitForTimeout(60);
  if (shot) { await marker(tx, ty, name); await page.screenshot({ path: `${S}/${shot}.png` }); await clearMarker(); }
  await page.mouse.up(); await page.waitForTimeout(80);
  const after = await sig();
  const landed = await probeAt(tx, ty);
  const result = { grabbed, moved: diffSig(before, after), underCursorAfter: landed, trace };
  results[key] = result;
  console.log(`== ${name}: grabbed=${grabbed}`); console.log(JSON.stringify({ moved: result.moved, underCursorAfter: landed }));
  return result;
}
await page.screenshot({ path: `${S}/p2-0-initial.png` });
// —— E：抓绣球花头顶部（命中体最高点）平移 150px，松手后同一点仍是绣球 ——
// 在初始状态上做（三株绣球都在台地内部；后面的用例会把绣球挪到台地边缘，花头悬空在草坪上方时
// 抓取点不在抬高后的地形上，属于另一种情形）。做完点「撤销」还原，顺便验证一次拖拽只产生一条历史。
// 自上而下扫描台地区域，第一次抓到绣球的点已接近花头顶部；再沿同一列向上逼近命中体上缘。
const initialSig = await sig();
const hydrangea = await findByHead("绣球", { xs: range(380, 1150, 24), ys: range(270, 470, 20) });
console.log("hydrangea found at", JSON.stringify(hydrangea));
if (hydrangea) {
  let top = hydrangea.y;
  for (let y = hydrangea.y - 6; y >= 120; y -= 6) {
    const r = await probeAt(hydrangea.x, y);
    if (r.dragging === "true" && (r.head || "").includes("绣球")) top = y; else break;
  }
  const grabY = top + 4;
  const towardCenter = hydrangea.x > 720 ? -150 : 150;
  const e = await drag("E hydrangea flower-head top, 150px sideways", hydrangea.x, grabY, hydrangea.x + towardCenter, grabY, 30, "p2-0b-flower-head-top");
  e.stillHydrangea = e.underCursorAfter.dragging === "true" && (e.underCursorAfter.head || "").includes("绣球");
  await page.getByRole("button", { name: "撤销" }).click();
  await page.waitForTimeout(200);
  e.undoRestores = (await sig()) === initialSig;
  console.log(JSON.stringify({ grabTop: { x: hydrangea.x, y: grabY, firstHitY: hydrangea.y }, stillHydrangea: e.stillHydrangea, undoRestores: e.undoRestores }));
} else {
  results.E = { error: "no hydrangea found on the terrace" };
}

await drag("A terrace plant, same level, 200px left", 905, 378, 705, 378, 30, "p2-1-terrace-same-level");
await drag("T1 terrace plant -> down onto lawn", 705, 378, 780, 760, 30, "p2-1b-terrace-to-lawn");
const grass = await findByHead("观赏草", { xs: range(380, 1100, 28), ys: range(640, 780, 28) });
console.log("grass found at", JSON.stringify(grass));
if (grass) {
  await drag("B lawn grass, same level, 220px right", grass.x, grass.y, grass.x + 220, grass.y, 30, "p2-2-lawn-same-level");
  await drag("C lawn grass -> up onto terrace", grass.x + 220, grass.y, 760, 330, 30, "p2-3-lawn-to-terrace");
}
await drag("D terrace plant, 3-step fast drag", 981, 387, 1000, 500, 3, "p2-4-fast");

// —— F：建造模式拖台地 30 步（向南 200px），每步读选中卡的中心 Z：序列必须单调、无回跳 ——
await page.getByRole("button", { name: "建造模式" }).click();
await page.waitForTimeout(400);
// 从东侧开始找台地空白处（避开床位 / 结构 / 禁植区，它们会先于台地被命中）。
const terrace = await findByHead("台地", { xs: range(1100, 380, -28), ys: range(300, 440, 28) });
console.log("terrace found at", JSON.stringify(terrace));
if (terrace) {
  const startZ = await field("中心 Z");
  const f = await drag("F build mode: terrace 30 steps south", terrace.x, terrace.y, terrace.x, terrace.y + 200, 30, "p2-7-terrace-drag", {
    onStep: async () => ({ x: await field("中心 X"), z: await field("中心 Z") })
  });
  const zs = f.trace.map((step) => step.z).filter((z) => Number.isFinite(z));
  const backJumps = [];
  for (let i = 1; i < zs.length; i++) if (zs[i] < zs[i - 1] - 1e-9) backJumps.push({ step: i + 1, from: zs[i - 1], to: zs[i] });
  f.startZ = startZ;
  f.landing = zs;
  f.backJumps = backJumps;
  f.monotonic = zs.length === f.trace.length && backJumps.length === 0 && zs[zs.length - 1] > startZ;
  f.stillTerrace = f.underCursorAfter.dragging === "true" && (f.underCursorAfter.head || "").includes("台地");
  console.log(JSON.stringify({ startZ, landing: zs, backJumps, monotonic: f.monotonic, stillTerrace: f.stillTerrace }));
} else {
  results.F = { error: "no terrace found in build mode" };
}

// —— G：撤销 F 回到干净布局，进入平面（正交）模式再拖台地 30 步（向南 120px）：
//        每步读选中卡的中心 Z 与 data-camera 的 zoom，序列必须单调、zoom 全程不变 ——
if (terrace) {
  await page.getByRole("button", { name: "撤销" }).click();
  await page.waitForTimeout(200);
  await page.getByRole("button", { name: "俯视视角" }).click();
  await page.waitForFunction(() => { const raw = document.querySelector(".scene-panel")?.dataset.camera; return Boolean(raw) && JSON.parse(raw).kind === "orthographic"; }, null, { timeout: 10000 });
  await page.waitForTimeout(600);
  const readCamera = () => page.evaluate(() => JSON.parse(document.querySelector(".scene-panel").dataset.camera));
  const cam = await readCamera();
  const canvas = await page.locator(".scene-panel canvas").boundingBox();
  const toScreen = (x, z) => ({ x: canvas.x + canvas.width / 2 + (x - cam.target[0]) * cam.zoom, y: canvas.y + canvas.height / 2 + (z - cam.target[2]) * cam.zoom });
  // 台地上避开床位 / 结构 / 禁植区的候选点（它们会先于台地被命中）
  let planTerrace = null;
  for (const [wx, wz] of [[-2.4, -3.0], [2.4, -3.0], [-2.4, -1.7], [2.4, -1.7], [-5.9, -3.0], [5.9, -3.0]]) {
    const point = toScreen(wx, wz);
    const r = await probeAt(point.x, point.y);
    if (r.dragging === "true" && (r.head || "").includes("台地")) { planTerrace = { ...point, wx, wz, head: r.head }; break; }
  }
  console.log("plan terrace found at", JSON.stringify(planTerrace));
  if (planTerrace) {
    const startZ = await field("中心 Z");
    const g = await drag("G plan mode: terrace 30 steps south", planTerrace.x, planTerrace.y, planTerrace.x, planTerrace.y + 120, 30, "p2-8-plan-terrace-drag", {
      onStep: async () => ({ z: await field("中心 Z"), zoom: (await readCamera()).zoom })
    });
    const zs = g.trace.map((step) => step.z).filter((z) => Number.isFinite(z));
    const backJumps = [];
    for (let i = 1; i < zs.length; i++) if (zs[i] < zs[i - 1] - 1e-9) backJumps.push({ step: i + 1, from: zs[i - 1], to: zs[i] });
    const zooms = g.trace.map((step) => step.zoom);
    g.startZ = startZ;
    g.landing = zs;
    g.backJumps = backJumps;
    g.zooms = [...new Set(zooms)];
    g.zoomConstant = zooms.length === g.trace.length && zooms.every((zoom) => Math.abs(zoom - cam.zoom) < 1e-6);
    g.monotonic = zs.length === g.trace.length && backJumps.length === 0 && zs[zs.length - 1] > startZ;
    // 松手点上通常压着没跟着动的床位 / 结构（它们先于台地被命中），所以 stillTerrace 只记录、不验收（与 F 一致）。
    g.stillTerrace = g.underCursorAfter.dragging === "true" && (g.underCursorAfter.head || "").includes("台地");
    console.log(JSON.stringify({ startZ, landing: zs, backJumps, zooms: g.zooms, fitZoom: cam.zoom, monotonic: g.monotonic, zoomConstant: g.zoomConstant, stillTerrace: g.stillTerrace }));
  } else {
    results.G = { error: "no terrace found in plan mode" };
  }
} else {
  results.G = { error: "skipped: F found no terrace" };
}

await page.screenshot({ path: `${S}/p2-5-final.png` });
await browser.close();

const under = (key) => results[key]?.underCursorAfter?.dragging === "true";
const acceptance = {
  C: under("C"),
  T1: under("T1"),
  E: under("E") && results.E?.stillHydrangea === true,
  undoAfterE: results.E?.undoRestores === true,
  F: results.F?.monotonic === true,
  G: results.G?.monotonic === true && results.G?.zoomConstant === true
};
const passed = Object.values(acceptance).every(Boolean);
console.log(`ACCEPTANCE ${passed ? "PASS" : "FAIL"} ${JSON.stringify(acceptance)}`);
if (!passed) process.exitCode = 1;
