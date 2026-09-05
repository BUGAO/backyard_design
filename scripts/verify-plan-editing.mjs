// 平面编辑器验收（阶段 2A：符号标签 / 手柄 / 吸附标注，设计文档 01 §7 步骤 1–3 与 6）
//
// 在运行中的工作台里（需要 go run ./cmd/server 与 npm run dev；只改内存状态，不调用任何保存接口）：
//   1. F1 平面符号：进入「俯视视角」后 .plan-label「灌木月季 ×4」可见，其中心距该组单株几何中心的投影 ≤ 12px；
//      在标签中心按下仍能抓到月季（标签不拦截指针）；床位标签「西侧向阳花床」可见；
//      点「平面符号」→ data-scene-signature 不变、株心像素色变化（叶片隐藏、冠幅圆变实），再点一次恢复。
//   2. F2 手柄：建造模式选中西侧向阳花床 → 东边手柄悬停光标 ew-resize；
//      按住 Alt（关吸附）向东拖 1m（zoom 像素）→ 宽 4.4 / 中心 X −3.4、西边世界坐标不变（−5.6），撤销标签
//      「调整西侧向阳花床尺寸」，撤销一次即复原且历史为空（一次手势一条历史）；
//      吸附开启再拖同样距离 → 运动边吸到台阶下石板平台的西边（x=−1.125，红色引导线 id=stair-landing）→ 宽 4.475；
//      选中「台阶下石板平台」→ 旋转手柄沿四分之一圆弧拖到东侧 → 旋转 90°、标注显示角度、撤销标签「旋转台阶下石板平台」；
//      按住 Alt 重复到 40° 方向 → 角度不是 15 的倍数。
//   3. F3 吸附标注：拖平台向南 0.9m（三条线都远离其他项的边 / 中心线）→ 北边吸到 0.1m 网格（中心 Z = 2.9，偏移 0.9）；
//      拖平台向西让西边距西侧花床东边 0.03m → 拖拽中 interactionStore.guides 含 id=sunny-west-bed 的竖线，
//      .drag-dimension 文案匹配 /^\d\.\d\d m × \d\.\d\d m/；按住 Alt 向南 0.35m → 落点 Z=2.35 不在 0.1 网格上、无引导线。
//   6. 回归：切回种植模式并「适应花园」后重跑 verify-plan-mode 的拟合 / 采样 / 常绿足迹断言，文档签名与初始一致。
// 用法：GARDEN_VERIFY_URL=http://127.0.0.1:5173/ GARDEN_VERIFY_OUT=dist/verify/plan-edit node scripts/verify-plan-editing.mjs
// 像素坐标假定内置模板（西侧向阳花床 −3.9/−0.55 3.4×1.9，台阶下石板平台 0/2.0 2.25×1.8）与 1440×1000 视口。
// 辅助函数（采样 / 拟合断言 / 探测）在 scripts/lib/garden-verify.mjs，与 verify-plan-mode / drag-accuracy-probe 共用。

import { mkdirSync } from "node:fs";

import { chromium } from "playwright";

import {
  assertEvergreenFootprints,
  assertPlanFit,
  cameraProjector,
  canvasBox,
  colorDistance,
  createProbe,
  enterPlanMode,
  hex,
  makeAssert,
  openWorkbench,
  parsePlants,
  readCamera,
  samplePatch,
  screenshotPng
} from "./lib/garden-verify.mjs";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";
const outDir = process.env.GARDEN_VERIFY_OUT || "dist/verify/plan-edit";
mkdirSync(outDir, { recursive: true });

const assert = makeAssert("verify-plan-editing");
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const onGrid = (value, step = 0.1) => near(value / step, Math.round(value / step), 1e-6);
// 内置模板里的两个被测项
const BED = { id: "sunny-west-bed", name: "西侧向阳花床", x: -3.9, z: -0.55, width: 3.4, depth: 1.9 };
const PLATFORM = { id: "stair-landing", name: "台阶下石板平台", x: 0, z: 2.0, width: 2.25, depth: 1.8 };
// 旋转手柄离项局部北边的像素距离（interaction/handleMath.js HANDLE_PX.rotateOffset）
const ROTATE_OFFSET_PX = 28;

// 规则引擎硬警告涉及的单株 id（带红色冲突标记）：GET /api/designs 取当前打开的设计（列表首项），POST /api/evaluate 评估。
// 经 Vite 代理访问 Go 服务；失败时返回空集合（只影响采样的株选择）。
async function conflictedSpecimenIds(page, url) {
  try {
    const designs = await (await page.request.get(new URL("/api/designs", url).href)).json();
    const state = designs?.[0]?.state;
    if (!state) return new Set();
    const evaluation = await (await page.request.post(new URL("/api/evaluate", url).href, { data: state })).json();
    return new Set((evaluation?.hardWarnings || []).flatMap((warning) => warning.relatedSpecimenIds || []));
  } catch {
    return new Set();
  }
}

const browser = await chromium.launch({ headless: true });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await openWorkbench(page, baseUrl);

  const scene = page.getByLabel("交互式 3D 花园场景");
  const { head, field, probeAt, sig } = createProbe(page);
  const shot = (name, options) => screenshotPng(page, `${outDir}/${name}.png`, options);
  const bodyCursor = () => page.evaluate(() => document.body.style.cursor || "");
  const guides = () => page.evaluate(() => window.__garden?.interactionStore?.getState().guides ?? []);
  const dimensionText = () => page.evaluate(() => document.querySelector(".drag-dimension")?.textContent ?? null);
  const undoTitle = () => page.getByRole("button", { name: "撤销" }).getAttribute("title");
  const undoEnabled = () => page.getByRole("button", { name: "撤销" }).isEnabled();
  const clickUndo = async () => {
    await page.getByRole("button", { name: "撤销" }).click();
    await page.waitForTimeout(250);
  };
  const dragging = () => scene.getAttribute("data-dragging");
  // 上一帧的渲染统计（等两帧再读，保证读到开关生效后的帧）：阶段 2C 起植物按物种组实例化（每个部件一个
  // InstancedMesh），隐藏叶片后 draw call 只少掉叶 / 花 / 足迹部件，三角形数才是「叶片被隐藏」的可靠证据。
  const drawStats = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              const render = window.__garden?.bridgeRef?.current?.get?.()?.gl?.info?.render;
              resolve(render ? { calls: render.calls, triangles: render.triangles } : null);
            })
          )
        )
    );

  // 带插值的鼠标拖拽：from → to（steps 步），可在松手前采样（onBeforeUp），可按住 Alt。
  async function dragPointer(from, to, { steps = 30, alt = false, onStep, onBeforeUp } = {}) {
    if (alt) await page.keyboard.down("Alt");
    try {
      await page.mouse.move(from.x, from.y);
      await page.waitForTimeout(80);
      await page.mouse.down();
      await page.waitForTimeout(60);
      const trace = [];
      for (let step = 1; step <= steps; step += 1) {
        await page.mouse.move(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
        await page.waitForTimeout(onStep ? 40 : 16);
        if (onStep) trace.push(await onStep(step));
      }
      await page.waitForTimeout(120);
      const before = onBeforeUp ? await onBeforeUp() : undefined;
      await page.mouse.up();
      await page.waitForTimeout(250);
      return { trace, before };
    } finally {
      if (alt) await page.keyboard.up("Alt");
    }
  }

  // 沿圆弧拖拽（旋转手柄）：从 fromAngle 到 toAngle（屏幕角度，0 = 东、−90 = 北，顺时针为正）。
  async function dragArc(center, radius, fromAngle, toAngle, { steps = 30, alt = false, onBeforeUp } = {}) {
    const at = (deg) => ({ x: center.x + radius * Math.cos((deg * Math.PI) / 180), y: center.y + radius * Math.sin((deg * Math.PI) / 180) });
    if (alt) await page.keyboard.down("Alt");
    try {
      const start = at(fromAngle);
      await page.mouse.move(start.x, start.y);
      await page.waitForTimeout(80);
      await page.mouse.down();
      await page.waitForTimeout(60);
      for (let step = 1; step <= steps; step += 1) {
        const point = at(fromAngle + ((toAngle - fromAngle) * step) / steps);
        await page.mouse.move(point.x, point.y);
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(120);
      const before = onBeforeUp ? await onBeforeUp() : undefined;
      await page.mouse.up();
      await page.waitForTimeout(250);
      return before;
    } finally {
      if (alt) await page.keyboard.up("Alt");
    }
  }

  // 建造模式下点选一个模板项（按下不动松开：只选中不移动），断言选中卡标题。
  async function selectItem(point, name) {
    const result = await probeAt(point.x, point.y);
    assert(result.dragging === "true" && (result.head || "").includes(name), `pressing at (${point.x.toFixed(0)},${point.y.toFixed(0)}) should grab ${name}, got ${JSON.stringify(result)}`);
    await page.waitForTimeout(150);
    assert((await head() || "").includes(name), `${name} should stay selected after the press, card head = ${await head()}`);
  }

  // —— 1. F1 平面符号：标签可见且位置正确；标签中心可抓到植株；「平面符号」开关 ——
  const initialSignature = await sig();
  const fit = await enterPlanMode(page);
  assert(fit.kind === "orthographic", `expected orthographic camera, got ${JSON.stringify(fit)}`);
  let camera = fit;
  let canvas = await canvasBox(page);
  let project = cameraProjector(camera, canvas);
  const refreshProjector = async () => {
    camera = await readCamera(page);
    canvas = await canvasBox(page);
    project = cameraProjector(camera, canvas);
  };

  const plants = parsePlants(initialSignature);
  const rose = plants.rose;
  assert(rose && rose.specimens.length === 4, `expected 4 rose specimens in the saved design, got ${JSON.stringify(rose)}`);
  const roseLabel = page.locator(".plan-label", { hasText: `灌木月季 ×${rose.specimens.length}` });
  await roseLabel.first().waitFor({ state: "visible", timeout: 8000 });
  const labelBox = await roseLabel.first().boundingBox();
  const labelCenter = { x: labelBox.x + labelBox.width / 2, y: labelBox.y + labelBox.height / 2 };
  const roseMean = {
    x: rose.specimens.reduce((sum, specimen) => sum + specimen.x, 0) / rose.specimens.length,
    z: rose.specimens.reduce((sum, specimen) => sum + specimen.z, 0) / rose.specimens.length
  };
  const expectedLabel = project(roseMean.x, roseMean.z);
  const labelOffset = Math.hypot(labelCenter.x - expectedLabel.x, labelCenter.y - expectedLabel.y);
  assert(labelOffset <= 12, `灌木月季 label centre is ${labelOffset.toFixed(1)}px away from the specimen centroid projection (${expectedLabel.x.toFixed(0)},${expectedLabel.y.toFixed(0)}) vs (${labelCenter.x.toFixed(0)},${labelCenter.y.toFixed(0)})`);
  await page.locator(".plan-label", { hasText: BED.name }).first().waitFor({ state: "visible", timeout: 5000 });
  const labelCount = await page.locator(".plan-label").count();
  assert(labelCount >= 8 && labelCount <= 30, `expected between 8 and 30 plan labels, found ${labelCount}`);
  // 标签不拦截指针：在标签中心按下抓到的是月季（组质心落在 rose-1 的命中体内）
  const grabbed = await probeAt(labelCenter.x, labelCenter.y);
  assert(grabbed.dragging === "true" && (grabbed.head || "").includes("灌木月季"), `pressing on the label centre should grab 灌木月季, got ${JSON.stringify(grabbed)}`);
  await page.waitForTimeout(200);
  const shotOverlay = await shot("01-plan-overlay");
  console.log(`plan labels: ${labelCount} labels, 灌木月季 ×${rose.specimens.length} centre offset ${labelOffset.toFixed(1)}px, press on label → ${grabbed.head}`);

  // 「平面符号」：签名不变；株心像素色变化（叶片隐藏、冠幅圆变实）。
  // 避开被标签盖住的株心，也避开带规则冲突标记的株（红色菱形悬在株心上方、不属于叶片组，两种画法都在）：
  // 冲突株从规则引擎的硬警告里取（保存的设计里月季 / 绣球 / 黄杨都在床外）。
  const labelBoxes = await page.locator(".plan-label").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })));
  const underLabel = (point) => labelBoxes.some((box) => point.x >= box.x - 2 && point.x <= box.x + box.width + 2 && point.y >= box.y - 2 && point.y <= box.y + box.height + 2);
  const conflicted = await conflictedSpecimenIds(page, baseUrl);
  const sampled = [];
  for (const plantId of ["peony", "rose", "hydrangea", "boxwood", "custom-maple", "evergreen", "perennial", "grass"]) {
    for (const specimen of plants[plantId]?.specimens || []) {
      const point = project(specimen.x, specimen.z);
      if (!underLabel(point) && !conflicted.has(specimen.id)) sampled.push({ id: specimen.id, point });
    }
  }
  assert(sampled.length >= 6, `too few specimen centres clear of labels / conflict markers to sample (${sampled.length}, conflicted ${conflicted.size})`);
  const signatureBeforeToggle = await sig();
  const statsOverlay = await drawStats();
  assert(statsOverlay && statsOverlay.calls > 40 && statsOverlay.triangles > 10000, `overlay plan view should draw the foliage (instanced plant parts, tens of thousands of triangles), got ${JSON.stringify(statsOverlay)}`);
  const callsOverlay = statsOverlay.calls;
  const symbolsButton = page.getByRole("button", { name: "平面符号" });
  assert((await symbolsButton.getAttribute("aria-pressed")) === "false", "平面符号 should start unpressed (overlay)");
  await symbolsButton.click();
  await page.waitForTimeout(500);
  assert((await symbolsButton.getAttribute("aria-pressed")) === "true", "平面符号 should be pressed after one click");
  assert((await sig()) === signatureBeforeToggle, "toggling 平面符号 must not change the document signature");
  const statsSymbols = await drawStats();
  const callsSymbols = statsSymbols?.calls ?? null;
  assert(
    statsSymbols && callsSymbols > 0 && callsSymbols < callsOverlay && statsSymbols.triangles < statsOverlay.triangles * 0.5,
    `平面符号 should hide the foliage meshes: draw calls ${callsOverlay} → ${callsSymbols}, triangles ${statsOverlay.triangles} → ${statsSymbols?.triangles} (expected fewer calls and < 50% triangles)`
  );
  const shotSymbols = await shot("02-plan-symbols");
  // 像素证据：株心颜色从「叶片 + 淡淡冠幅圆」变成「实心冠幅圆 + 地面」；不同物种的叶片色与组色接近程度不同，
  // 按设计阈值要求至少有株心变化 > 30（常绿灌木 / 观赏草最明显），其余只记录。
  const changes = sampled.map(({ id, point }) => {
    const before = samplePatch(shotOverlay.png, point.x, point.y);
    const after = samplePatch(shotSymbols.png, point.x, point.y);
    return { id, before: hex(before), after: hex(after), distance: colorDistance(before, after) };
  });
  const changed = changes.filter((entry) => entry.distance > 30);
  const strongest = changes.reduce((best, entry) => (entry.distance > best.distance ? entry : best), changes[0]);
  assert(changed.length >= 1, `平面符号 should change at least one specimen centre by > 30: ${JSON.stringify(changes)}`);
  await symbolsButton.click();
  await page.waitForTimeout(400);
  assert((await symbolsButton.getAttribute("aria-pressed")) === "false", "平面符号 should toggle back to overlay");
  assert((await sig()) === signatureBeforeToggle, "toggling 平面符号 back must not change the document signature");
  const statsRestored = await drawStats();
  const callsRestored = statsRestored?.calls ?? null;
  assert(
    statsRestored && Math.abs(callsRestored - callsOverlay) <= callsOverlay * 0.1 && Math.abs(statsRestored.triangles - statsOverlay.triangles) <= statsOverlay.triangles * 0.1,
    `foliage should come back after toggling 平面符号 off: draw calls ${callsOverlay} → ${callsSymbols} → ${callsRestored}, triangles ${statsOverlay.triangles} → ${statsSymbols.triangles} → ${statsRestored?.triangles}`
  );
  console.log(`plan symbols: signature unchanged, draw calls ${callsOverlay} → ${callsSymbols} → ${callsRestored}, triangles ${statsOverlay.triangles} → ${statsSymbols.triangles} → ${statsRestored.triangles}, ${changed.length}/${sampled.length} specimen centres changed > 30 (max ${strongest.id} ${strongest.before} → ${strongest.after} Δ${strongest.distance})`);

  // —— 2. F2 手柄：建造模式选中西侧向阳花床 → 东边手柄光标 → Alt 自由缩放 → 撤销 → 吸边缩放 → 旋转 ——
  await page.getByRole("button", { name: "建造模式" }).click();
  await page.waitForTimeout(300);
  await refreshProjector();
  const bedCenter = project(BED.x, BED.z);
  await selectItem(bedCenter, BED.name);
  assert(near(await field("宽（米）"), BED.width) && near(await field("中心 X"), BED.x), `bed card should show width ${BED.width} / centre X ${BED.x}`);
  const eastHandle = project(BED.x + BED.width / 2, BED.z);
  await page.mouse.move(eastHandle.x - 40, eastHandle.y + 30);
  await page.waitForTimeout(80);
  await page.mouse.move(eastHandle.x, eastHandle.y, { steps: 6 });
  await page.waitForTimeout(250);
  assert((await bodyCursor()) === "ew-resize", `hovering the east handle should set cursor ew-resize, got "${await bodyCursor()}"`);
  await shot("03-bed-handles");

  // 2a. Alt（临时关吸附）向东拖 1m：宽 +1、西边不动、一条历史
  const signatureBeforeResize = await sig();
  assert(!(await undoEnabled()), "history should be empty before the first resize");
  const metre = Math.round(camera.zoom);
  const resizeA = await dragPointer(eastHandle, { x: eastHandle.x + metre, y: eastHandle.y }, {
    alt: true,
    onBeforeUp: async () => ({ dragging: await dragging(), cursor: await bodyCursor(), dimension: await dimensionText(), guides: await guides() })
  });
  assert(resizeA.before.dragging === "true", "handle drag should put the scene into data-dragging=true");
  assert(resizeA.before.cursor === "ew-resize", `cursor during the east-handle drag should stay ew-resize, got "${resizeA.before.cursor}"`);
  assert(/^\d\.\d\d m × \d\.\d\d m/.test(resizeA.before.dimension || ""), `drag dimension label should read "W m × D m", got ${JSON.stringify(resizeA.before.dimension)}`);
  assert(resizeA.before.guides.length === 0, `Alt should suppress snap guides, got ${JSON.stringify(resizeA.before.guides)}`);
  const widthA = await field("宽（米）");
  const centerA = await field("中心 X");
  assert(near(widthA, 4.4, 1e-6), `east handle dragged 1 m with Alt should give width 4.4, got ${widthA}`);
  assert(near(centerA, -3.4, 1e-6), `centre X should move to −3.4 (west edge fixed at −5.6), got ${centerA}`);
  assert(near(centerA - widthA / 2, BED.x - BED.width / 2, 1e-6), `west edge must stay at ${BED.x - BED.width / 2}, got ${centerA - widthA / 2}`);
  assert(near(await field("深（米）"), BED.depth) && near(await field("中心 Z"), BED.z), "an east-handle drag must not change depth or centre Z");
  const title = await undoTitle();
  assert(title.includes(`调整${BED.name}尺寸`), `undo label should be 调整${BED.name}尺寸, title = ${title}`);
  await clickUndo();
  assert((await sig()) === signatureBeforeResize, "one undo should restore the pre-resize signature (one history entry per gesture)");
  assert(near(await field("宽（米）"), BED.width) && near(await field("中心 X"), BED.x), "undo should restore width 3.4 / centre X −3.9");
  assert(!(await undoEnabled()), "history should be empty again after undoing the single resize entry");
  console.log(`resize (Alt): width ${BED.width} → ${widthA}, centre X ${BED.x} → ${centerA}, dimension "${resizeA.before.dimension}", undo label "${title}"`);

  // 2b. 吸附开启：同样拖 1m，运动边（−1.2）吸到台阶下石板平台的西边 −1.125（引导线 id=stair-landing）
  assert((await page.getByRole("button", { name: "吸附" }).getAttribute("aria-pressed")) === "true", "吸附 should be on by default");
  await refreshProjector();
  const eastHandle2 = project(BED.x + BED.width / 2, BED.z);
  let guideSeen = null;
  const resizeB = await dragPointer(eastHandle2, { x: eastHandle2.x + metre, y: eastHandle2.y }, {
    onStep: async () => {
      const current = await guides();
      if (current.some((guide) => guide.id === PLATFORM.id)) guideSeen = current;
      return current.length;
    },
    onBeforeUp: async () => ({ guides: await guides(), dimension: await dimensionText() })
  });
  const snappedEdge = resizeB.before.guides.find((guide) => guide.axis === "x" && guide.id === PLATFORM.id);
  assert(snappedEdge, `resizing the east edge next to the platform should show a red guide with id ${PLATFORM.id}, guides = ${JSON.stringify(resizeB.before.guides)} (seen: ${JSON.stringify(guideSeen)})`);
  assert(near(snappedEdge.value, PLATFORM.x - PLATFORM.width / 2), `guide should sit on the platform west edge −1.125, got ${snappedEdge.value}`);
  const widthB = await field("宽（米）");
  const centerB = await field("中心 X");
  assert(near(widthB, 4.475, 1e-6), `east edge should snap to −1.125 → width 4.475, got ${widthB}`);
  assert(near(centerB + widthB / 2, -1.125, 1e-6), `east edge should land on −1.125, got ${centerB + widthB / 2}`);
  assert(near(centerB - widthB / 2, BED.x - BED.width / 2, 1e-6), `west edge must stay at ${BED.x - BED.width / 2}, got ${centerB - widthB / 2}`);
  assert((await guides()).length === 0, "guides must be cleared when the gesture ends");
  await clickUndo();
  assert((await sig()) === signatureBeforeResize, "undo should restore the pre-resize signature after the snapped resize");
  console.log(`resize (snap): east edge snapped to ${snappedEdge.value} (${snappedEdge.id}/${snappedEdge.edge}), width ${widthB}, centre X ${centerB}, dimension "${resizeB.before.dimension}"`);

  // 2c. 旋转：选中台阶下石板平台，旋转手柄（局部北边外 28px）沿四分之一圆弧拖到东侧 → 90°
  await refreshProjector();
  const platformCenter = project(PLATFORM.x, PLATFORM.z);
  await selectItem(platformCenter, PLATFORM.name);
  assert(near(await field("旋转（度）"), 0), "platform should start at 0°");
  const rotateRadius = (PLATFORM.depth / 2) * camera.zoom + ROTATE_OFFSET_PX;
  const rotateHandle = { x: platformCenter.x, y: platformCenter.y - rotateRadius };
  await page.mouse.move(rotateHandle.x + 30, rotateHandle.y - 30);
  await page.waitForTimeout(80);
  await page.mouse.move(rotateHandle.x, rotateHandle.y, { steps: 6 });
  await page.waitForTimeout(250);
  assert((await bodyCursor()) === "grab", `hovering the rotate handle should set cursor grab, got "${await bodyCursor()}"`);
  const signatureBeforeRotate = await sig();
  const rotateInfo = await dragArc(platformCenter, rotateRadius, -90, 0, {
    onBeforeUp: async () => ({ dragging: await dragging(), dimension: await dimensionText(), cursor: await bodyCursor() })
  });
  assert(rotateInfo.dragging === "true", "rotate handle drag should put the scene into data-dragging=true");
  assert(rotateInfo.cursor === "grabbing", `cursor during a rotate drag should be grabbing, got "${rotateInfo.cursor}"`);
  assert(/^\d+(\.\d+)?°/.test(rotateInfo.dimension || ""), `dimension label during rotation should show the angle, got ${JSON.stringify(rotateInfo.dimension)}`);
  const rotation = await field("旋转（度）");
  assert(near(rotation, 90, 1e-6), `dragging the rotate handle to the east should give 90°, got ${rotation}`);
  assert(near(await field("中心 X"), PLATFORM.x) && near(await field("中心 Z"), PLATFORM.z), "rotating must not move the platform");
  const rotateTitle = await undoTitle();
  assert(rotateTitle.includes(`旋转${PLATFORM.name}`), `undo label should be 旋转${PLATFORM.name}, title = ${rotateTitle}`);
  await clickUndo();
  assert((await sig()) === signatureBeforeRotate, "one undo should restore the pre-rotation signature");
  assert(near(await field("旋转（度）"), 0), "undo should restore 0°");
  // Alt：自由角度（40° 方向）→ 不是 15 的倍数
  await dragArc(platformCenter, rotateRadius, -90, -50, { alt: true });
  const freeRotation = await field("旋转（度）");
  assert(Number.isFinite(freeRotation) && Math.abs(freeRotation - 40) <= 2, `Alt rotate toward 40° should give ≈40°, got ${freeRotation}`);
  assert(!near(freeRotation / 15, Math.round(freeRotation / 15), 1e-6), `Alt should disable the 15° snap, got ${freeRotation}`);
  await clickUndo();
  assert((await sig()) === signatureBeforeRotate, "undo should restore the pre-rotation signature after the free rotation");
  assert(!(await undoEnabled()), "history should be empty after undoing every handle gesture");
  console.log(`rotate: snap → ${rotation}° (label "${rotateInfo.dimension}", undo "${rotateTitle}"), Alt → ${freeRotation}°`);

  // —— 3. F3 吸附与标注：移动平台 ——
  // 3a. 向南 0.9m（像素取整后 ≈ 0.905）：北边 1.1 → ≈2.005 吸到 0.1 网格 2.0 → 中心 Z 2.9（偏移 0.9）；x 线吸到中心线 0。
  //     内置模板里 0.9m 处三条线（北 2.0 / 南 3.8 / 中 2.9）与其他项的边 / 中心线都相距 ≥ 0.2m，走的是纯网格吸附
  //    （0.37m 会让南边吸到「草坪镶边带」的中心线 3.25）。
  await refreshProjector();
  const platformCenter2 = project(PLATFORM.x, PLATFORM.z);
  const signatureBeforeMove = await sig();
  const dz = Math.round(0.9 * camera.zoom);
  await dragPointer(platformCenter2, { x: platformCenter2.x, y: platformCenter2.y + dz });
  const movedZ = await field("中心 Z");
  const movedX = await field("中心 X");
  assert(onGrid(movedZ - PLATFORM.depth / 2), `north edge should land on the 0.1 m grid, got ${movedZ - PLATFORM.depth / 2}`);
  assert(near(movedZ, 2.9, 1e-6), `platform dragged 0.9 m south should snap its north edge to 2.0 → centre Z 2.9, got ${movedZ}`);
  assert(onGrid(movedZ - PLATFORM.z), `centre Z offset should be a multiple of 0.1, got ${movedZ - PLATFORM.z}`);
  assert(near(movedX, PLATFORM.x, 1e-6), `a vertical drag must keep centre X at ${PLATFORM.x}, got ${movedX}`);
  assert((await undoTitle()).includes(`拖动${PLATFORM.name}`), `undo label should be 拖动${PLATFORM.name}, title = ${await undoTitle()}`);
  await clickUndo();
  assert((await sig()) === signatureBeforeMove, "undo should restore the platform position");
  console.log(`snap move: 0.9 m south → centre Z ${movedZ} (north edge ${movedZ - PLATFORM.depth / 2}), centre X ${movedX}`);

  // 3b. 向西：西边（−1.125）距西侧花床东边（−2.2）0.03m 时出现 id=sunny-west-bed 的竖向引导线 + 尺寸标注
  await refreshProjector();
  const platformCenter3 = project(PLATFORM.x, PLATFORM.z);
  const targetX = BED.x + BED.width / 2 + PLATFORM.width / 2 + 0.03; // −1.045
  const dx = Math.round((targetX - PLATFORM.x) * camera.zoom);
  const moveB = await dragPointer(platformCenter3, { x: platformCenter3.x + dx, y: platformCenter3.y }, {
    onBeforeUp: async () => ({ guides: await guides(), dimension: await dimensionText(), dragging: await dragging() })
  });
  assert(moveB.before.dragging === "true", "moving the platform should put the scene into data-dragging=true");
  assert(moveB.before.guides.length > 0, "a snap to another item's edge should produce at least one guide line");
  const bedGuide = moveB.before.guides.find((guide) => guide.axis === "x" && guide.id === BED.id);
  assert(bedGuide, `expected a vertical guide on ${BED.id}'s east edge, guides = ${JSON.stringify(moveB.before.guides)}`);
  assert(near(bedGuide.value, BED.x + BED.width / 2), `guide should sit on x = −2.2, got ${bedGuide.value}`);
  assert(/^\d\.\d\d m × \d\.\d\d m/.test(moveB.before.dimension || ""), `drag dimension label should read "W m × D m", got ${JSON.stringify(moveB.before.dimension)}`);
  assert(moveB.before.dimension.startsWith("2.25 m × 1.80 m"), `platform dimension label should start with 2.25 m × 1.80 m, got ${JSON.stringify(moveB.before.dimension)}`);
  const snappedX = await field("中心 X");
  assert(near(snappedX - PLATFORM.width / 2, BED.x + BED.width / 2, 1e-6), `platform west edge should snap onto the bed's east edge −2.2, got ${snappedX - PLATFORM.width / 2}`);
  assert((await guides()).length === 0, "guides must be cleared after the move ends");
  await clickUndo();
  assert((await sig()) === signatureBeforeMove, "undo should restore the platform position after the edge snap");
  console.log(`edge snap: guide x=${bedGuide.value} (${bedGuide.id}/${bedGuide.edge}), dimension "${moveB.before.dimension}", west edge → ${snappedX - PLATFORM.width / 2}`);

  // 3c. Alt：向南 0.35m → Z 2.35（0.05 取整）不在 0.1 网格上、无引导线
  await refreshProjector();
  const platformCenter4 = project(PLATFORM.x, PLATFORM.z);
  const dzAlt = Math.round(0.35 * camera.zoom);
  const moveC = await dragPointer(platformCenter4, { x: platformCenter4.x, y: platformCenter4.y + dzAlt }, {
    alt: true,
    onBeforeUp: async () => ({ guides: await guides() })
  });
  assert(moveC.before.guides.length === 0, `Alt should suppress guides while moving, got ${JSON.stringify(moveC.before.guides)}`);
  const freeZ = await field("中心 Z");
  assert(near(freeZ, 2.35, 1e-6), `Alt move 0.35 m south should land on 2.35 (0.05 rounding, no grid), got ${freeZ}`);
  assert(!onGrid(freeZ - PLATFORM.depth / 2), `with Alt the north edge must not land on the 0.1 m grid, got ${freeZ - PLATFORM.depth / 2}`);
  await clickUndo();
  assert((await sig()) === signatureBeforeMove, "undo should restore the platform position after the Alt move");
  assert(!(await undoEnabled()), "history should be empty after undoing every move");
  console.log(`Alt move: 0.35 m south → centre Z ${freeZ} (off grid), no guides`);

  // —— 6. 回归：种植模式 + 适应花园后重跑 verify-plan-mode 的拟合 / 采样 / 常绿足迹断言 ——
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "种植模式" }).click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "适应花园" }).click();
  await page.waitForTimeout(500);
  await refreshProjector();
  assert(near(camera.zoom, fit.zoom, 0.01), `适应花园 should restore zoom ${fit.zoom}, got ${camera.zoom}`);
  assert((await sig()) === initialSignature, "the document must be back to its initial signature after undoing everything");
  const shotFit = await shot("06-plan-fit");
  const { garden, free } = await assertPlanFit({ page, camera, project, png: shotFit.png, assert });
  const evergreenVisible = assertEvergreenFootprints({ png: shotFit.png, project, assert });
  console.log(`plan fit regression: zoom=${camera.zoom} garden=${Math.round(garden.right - garden.left)}x${Math.round(garden.bottom - garden.top)}px free=[${Math.round(free.left)},${Math.round(free.top)}]-[${Math.round(free.right)},${Math.round(free.bottom)}], evergreens ${evergreenVisible}/7`);

  console.log(`verify-plan-editing: 平面标签与符号开关、缩放 / 旋转手柄（Alt 自由 + 吸边 + 撤销标签）、网格 / 边缘吸附与尺寸标注、平面拟合回归 全部通过；截图在 ${outDir}`);
} finally {
  await browser.close();
}
