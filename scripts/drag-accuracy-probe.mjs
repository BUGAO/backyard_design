// 拖拽落点探测（2026-09-01 可用性审查的验收工具）
//
// 用真实鼠标事件（30 步插值）在运行中的工作台里拖拽植物，记录：
//   - 数据层坐标变化（读取 .scene-panel 的 data-scene-signature）
//   - 松手后同一屏幕位置再按下能否抓到同一对象（"是否跟手"）
//   - 带红圈指针标记的截图（输出到 PROBE_OUT，默认 dist/drag-probe）
// 用法：先启动 go run ./cmd/server 与 npm run dev，然后
//   node scripts/drag-accuracy-probe.mjs
// 阶段 1 验收标准：C 与 T1 两个跨高差用例的 underCursorAfter.dragging 必须为 "true"。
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
const sig = () => page.evaluate(() => document.querySelector(".scene-panel").dataset.sceneSignature);
const head = () => page.evaluate(() => document.querySelector(".selection-card .card-head")?.textContent?.trim() || null);
const marker = (x, y, label) => page.evaluate(([x, y, label]) => {
  let d = document.getElementById("probe-marker"); if (!d) { d = document.createElement("div"); d.id = "probe-marker"; document.body.appendChild(d); }
  d.style.cssText = `position:fixed;left:${x - 9}px;top:${y - 9}px;width:18px;height:18px;border:3px solid red;border-radius:50%;z-index:9999;pointer-events:none;box-shadow:0 0 0 2px white`;
  let t = document.getElementById("probe-label"); if (!t) { t = document.createElement("div"); t.id = "probe-label"; document.body.appendChild(t); }
  t.textContent = label; t.style.cssText = `position:fixed;left:${x + 14}px;top:${y - 10}px;background:red;color:#fff;font:bold 14px sans-serif;padding:2px 6px;z-index:9999;pointer-events:none`;
}, [x, y, label]);
const clearMarker = () => page.evaluate(() => { document.getElementById("probe-marker")?.remove(); document.getElementById("probe-label")?.remove(); });
function diffSig(a, b) { const pa = a.split(/[|,§]/), pb = b.split(/[|,§]/); const out = []; for (let i = 0; i < Math.max(pa.length, pb.length); i++) if (pa[i] !== pb[i]) out.push(`${pa[i]} -> ${pb[i]}`); return out; }
async function probeAt(x, y) { await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(45); const d = await page.evaluate(() => document.querySelector(".scene-panel").dataset.dragging); const h = await head(); await page.mouse.up(); await page.waitForTimeout(30); return { dragging: d, head: h }; }
async function drag(name, x, y, tx, ty, steps = 30, shot) {
  const before = await sig();
  await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(40);
  const grabbed = await head();
  for (let i = 1; i <= steps; i++) { await page.mouse.move(x + (tx - x) * i / steps, y + (ty - y) * i / steps); await page.waitForTimeout(12); }
  await page.waitForTimeout(60);
  if (shot) { await marker(tx, ty, name); await page.screenshot({ path: `${S}/${shot}.png` }); await clearMarker(); }
  await page.mouse.up(); await page.waitForTimeout(80);
  const after = await sig();
  const landed = await probeAt(tx, ty);
  console.log(`== ${name}: grabbed=${grabbed}`); console.log(JSON.stringify({ moved: diffSig(before, after), underCursorAfter: landed }));
}
await page.screenshot({ path: `${S}/p2-0-initial.png` });
await drag("A terrace plant, same level, 200px left", 905, 378, 705, 378, 30, "p2-1-terrace-same-level");
await drag("T1 terrace plant -> down onto lawn", 705, 378, 780, 760, 30, "p2-1b-terrace-to-lawn");
let grass = null;
for (let y = 640; y <= 780 && !grass; y += 28) for (let x = 380; x <= 1100 && !grass; x += 28) { const r = await probeAt(x, y); if (r.dragging === "true" && (r.head || "").includes("观赏草")) grass = { x, y }; }
console.log("grass found at", JSON.stringify(grass));
if (grass) {
  await drag("B lawn grass, same level, 220px right", grass.x, grass.y, grass.x + 220, grass.y, 30, "p2-2-lawn-same-level");
  await drag("C lawn grass -> up onto terrace", grass.x + 220, grass.y, 760, 330, 30, "p2-3-lawn-to-terrace");
}
await drag("D terrace plant, 3-step fast drag", 981, 387, 1000, 500, 3, "p2-4-fast");
await page.screenshot({ path: `${S}/p2-5-final.png` });
await browser.close();
