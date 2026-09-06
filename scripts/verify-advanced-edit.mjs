// 高级编辑验收（阶段 2B：同物种多组 / 多选 / 框选 / 复制 / 植物刷，计划 00 验收表 2B 三行 + 设计文档 01 §7 步骤 4–5）
//
// 在运行中的工作台里（需要 go run ./cmd/server 与 npm run dev；只改内存状态，不调用任何保存接口）：
//   0. 工具条「框选模式」开关（M）：aria-pressed 切换、提示行换成框选说明（截图供自审）。
//   a. 同物种多组：进入「俯视视角」后点两次「添加灌木月季」（attach 模式，各自在下层草坪点击落下）
//      → 列表出现「灌木月季」「灌木月季 #2」「灌木月季 #3」，签名里三段 rose 组；撤销一次 → #3 消失、两段 rose 组仍在。
//   b. 多选：点「选择灌木月季 #2」再 ⌘ / Ctrl + 点「选择绣球」→ 卡片「已选中 2 个对象」（带对齐 / 等距 / 复制 / 删除按钮）
//      → 「删除所选」→ 两行都消失、撤销标签「删除 2 个对象」→ 撤销一次两行都回来。
//   c. 框选：种植模式平面视角，Shift + 左键从芍药组包围盒外 0.5m 的西北角拖到东南角 → 拖拽中 .marquee-rect 可见且
//      与指针矩形一致（≤ 4px）→ 松手后卡片是「已选中芍药」（整组落框）或「已选中 N 个对象」；空白处 Shift 拖不动任何对象。
//   d. 复制：建造模式「添加平台」（落在下层草坪）→ ⌘D → 签名里两个 platform- 结构，副本偏移 (0.5, 0.5) 且被选中
//      （「已选中平台副本」），撤销标签「复制 1 个对象」。
//   e. 植物刷：种植模式选中「灌木月季」组，按住 B（工具条换成刷种提示）沿西侧向阳花床从 (−5.4, −1.0) 拖到 (−2.4, −1.0)
//      30 步 → 首组单株 +2～+3、新株全部在床内、与既有株距离 ≥ 0.9 m；松开 B 收刷；撤销一次全部消失（标签「刷种灌木月季（N 株）」）。
//   f. 回归：撤销到历史为空 → 签名与初始逐字一致；「适应花园」后重跑 verify-plan-mode 的拟合 / 采样 / 常绿足迹断言
//      （常绿足迹的像素采样按 1440×1000 标定，其他视口高度只记录不作断言）。
// 用法：GARDEN_VERIFY_URL=http://127.0.0.1:5173/ GARDEN_VERIFY_OUT=dist/verify/advanced-edit node scripts/verify-advanced-edit.mjs
//       GARDEN_VERIFY_HEIGHT=900 GARDEN_VERIFY_OUT=dist/verify/shots-2b …   （1440×900 截图自审）
// 像素坐标全部由正交相机投影（cameraProjector）反算，只假定内置模板（西侧向阳花床 −3.9/−0.55 3.4×1.9）；
// 芍药组的位置从 data-scene-signature 读取，不假定保存的设计。
// 辅助函数（采样 / 拟合断言 / 探测）在 scripts/lib/garden-verify.mjs，与 verify-plan-mode / verify-plan-editing 共用。

import { mkdirSync } from "node:fs";

import { chromium } from "playwright";

import {
  assertEvergreenFootprints,
  assertPlanFit,
  cameraProjector,
  canvasBox,
  createProbe,
  enterPlanMode,
  makeAssert,
  openWorkbench,
  readCamera,
  screenshotPng
} from "./lib/garden-verify.mjs";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";
const outDir = process.env.GARDEN_VERIFY_OUT || "dist/verify/advanced-edit";
const viewport = { width: 1440, height: Number(process.env.GARDEN_VERIFY_HEIGHT || 1000) };
mkdirSync(outDir, { recursive: true });

const assert = makeAssert("verify-advanced-edit");
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
// 内置模板的西侧向阳花床（刷子笔迹所在）：x ∈ [−5.6, −2.2]、z ∈ [−1.5, 0.4]
const BED = { id: "sunny-west-bed", name: "西侧向阳花床", x: -3.9, z: -0.55, width: 3.4, depth: 1.9 };
const inBed = (x, z) =>
  x >= BED.x - BED.width / 2 - 1e-9 && x <= BED.x + BED.width / 2 + 1e-9 && z >= BED.z - BED.depth / 2 - 1e-9 && z <= BED.z + BED.depth / 2 + 1e-9;
// ⌘（darwin）/ Ctrl：Chromium on macOS 把 Ctrl + 左键当右键，点击加选用 ⌘；快捷键两者都认
const MOD = process.platform === "darwin" ? "Meta" : "Control";

// 签名植物段（GardenScene.jsx）按组解析成数组（同物种多组时 plantId 会重复，lib 的 parsePlants 按 plantId 建键会覆盖）：
// `${plantId}:${color}:${count}:${enabled}:${x}:${z}:${id:x:z,…}|${plantId}:${x}:${z}` → { plantId, count, enabled, x, z, specimens }
function parsePlantGroups(signature) {
  const groups = [];
  for (const part of ((signature || "").split("§")[0] || "").split("|")) {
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
    groups.push({ plantId, color, count: Number(count), enabled: enabled === "true", x: Number(x), z: Number(z), specimens });
  }
  return groups;
}

// 结构段：{ id, kind, x, z }
function parseStructures(signature) {
  return ((signature || "").split("§")[1] || "")
    .split("|")
    .filter(Boolean)
    .map((part) => {
      const [id, kind, x, z] = part.split(":");
      return { id, kind, x: Number(x), z: Number(z) };
    });
}

const browser = await chromium.launch({ headless: true });

try {
  const page = await browser.newPage({ viewport });
  await openWorkbench(page, baseUrl);

  const scene = page.getByLabel("交互式 3D 花园场景");
  const { head, sig, probeAt } = createProbe(page);
  const shot = (name, options) => screenshotPng(page, `${outDir}/${name}.png`, options);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const undoTitle = () => button("撤销").getAttribute("title");
  const undoEnabled = () => button("撤销").isEnabled();
  const clickUndo = async () => {
    await button("撤销").click();
    await page.waitForTimeout(250);
  };
  const status = () => page.locator(".status-pill").textContent();
  const hint = () => page.locator(".scene-view-hint").textContent();
  const cardLabel = () => page.evaluate(() => document.querySelector(".selection-card")?.getAttribute("aria-label") || null);
  // 列表行按「X数量」输入框的 aria-label 精确计数（getByLabel 是子串匹配，「灌木月季数量」会同时匹配 #2 / #3 行）
  const rowCount = (name) => page.evaluate((label) => document.querySelectorAll(`input[aria-label="${label}"]`).length, `${name}数量`);
  const roseGroups = async () => parsePlantGroups(await sig()).filter((group) => group.plantId === "rose");

  let camera = null;
  let canvas = null;
  let project = null;
  const refreshProjector = async () => {
    camera = await readCamera(page);
    canvas = await canvasBox(page);
    project = cameraProjector(camera, canvas);
  };

  // 带插值的鼠标拖拽：from → to（steps 步）；可按住某个键（held），可在松手前采样（onBeforeUp）。
  async function dragPointer(from, to, { steps = 30, held = null, onBeforeUp } = {}) {
    if (held) await page.keyboard.down(held);
    try {
      await page.mouse.move(from.x, from.y);
      await page.waitForTimeout(80);
      await page.mouse.down();
      await page.waitForTimeout(60);
      for (let step = 1; step <= steps; step += 1) {
        await page.mouse.move(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(120);
      const before = onBeforeUp ? await onBeforeUp() : undefined;
      await page.mouse.up();
      await page.waitForTimeout(250);
      return before;
    } finally {
      if (held) await page.keyboard.up(held);
    }
  }

  // 点库按钮进入 attach 模式，再在画布上的世界点 (x, z) 点击落下；断言状态栏与选中卡。
  async function addAndDrop(buttonName, x, z, expectCard) {
    await button(buttonName).click();
    await page.waitForTimeout(200);
    assert((await scene.getAttribute("data-dragging")) === "true", `${buttonName} should enter attach mode (data-dragging=true)`);
    assert((await hint()).includes("点击落下"), `attach hint should replace the view hint, got "${await hint()}"`);
    const point = project(x, z);
    await page.mouse.move(point.x, point.y);
    await page.waitForTimeout(120);
    await page.mouse.down();
    await page.waitForTimeout(40);
    await page.mouse.up();
    await page.waitForTimeout(300);
    assert((await scene.getAttribute("data-dragging")) === "false", `${buttonName}: the object should be dropped after the click`);
    const label = await cardLabel();
    assert(label && label.includes(expectCard), `${buttonName}: selection card should read 已选中${expectCard}, got ${label}`);
  }

  // —— 0. 工具条「框选模式」开关（环绕视角）：M 切换、提示行换文案 ——
  const initialSignature = await sig();
  const marqueeToggle = button("框选模式");
  assert((await marqueeToggle.getAttribute("aria-pressed")) === "false", "框选模式 should start off");
  await page.keyboard.press("m");
  await page.waitForTimeout(150);
  assert((await marqueeToggle.getAttribute("aria-pressed")) === "true", "M should switch 框选模式 on");
  assert((await hint()).includes("框选"), `marquee mode hint should mention 框选, got "${await hint()}"`);
  await shot("00-orbit-marquee-mode");
  await marqueeToggle.click();
  await page.waitForTimeout(150);
  assert((await marqueeToggle.getAttribute("aria-pressed")) === "false", "clicking the toggle should switch 框选模式 off");
  console.log(`toolbar: 框选模式 toggled by M and by click, hint "${await hint()}"`);

  // —— a. 同物种多组：俯视视角下两次「添加灌木月季」→ #2 / #3；撤销一次 → #3 消失 ——
  const fit = await enterPlanMode(page);
  assert(fit.kind === "orthographic", `expected orthographic camera, got ${JSON.stringify(fit)}`);
  await refreshProjector();
  const baseRoseGroups = await roseGroups();
  assert(baseRoseGroups.length === 1, `expected one rose group in the saved design, got ${baseRoseGroups.length}`);
  const roseCount0 = baseRoseGroups[0].specimens.length;
  assert((await rowCount("灌木月季")) === 1 && (await rowCount("灌木月季 #2")) === 0, "the panel should start with a single 灌木月季 row");

  await addAndDrop("添加灌木月季", -3.0, 2.35, "灌木月季 #2");
  assert((await rowCount("灌木月季 #2")) === 1, "second rose group row 灌木月季 #2 should appear");
  await addAndDrop("添加灌木月季", 1.6, 2.35, "灌木月季 #3");
  assert((await rowCount("灌木月季 #3")) === 1, "third rose group row 灌木月季 #3 should appear");
  let groups = await roseGroups();
  assert(groups.length === 3, `signature should carry three rose groups, got ${groups.length}`);
  assert(groups[0].specimens.length === roseCount0 && groups[0].specimens[0]?.id === baseRoseGroups[0].specimens[0]?.id, "the first rose group must keep its specimens and ids");
  assert(groups[1].specimens.every((specimen) => /^rose-[0-9a-z]+(-\d+)?-\d+$/.test(specimen.id)), `second group specimen ids should be prefixed by the group id, got ${groups[1].specimens.map((s) => s.id).join(",")}`);
  assert((await undoTitle() || "").includes("灌木月季 #3"), `undo label should name 灌木月季 #3, got "${await undoTitle()}"`);
  await clickUndo();
  assert((await rowCount("灌木月季 #3")) === 0 && (await rowCount("灌木月季 #2")) === 1 && (await rowCount("灌木月季")) === 1, "undo should remove only 灌木月季 #3");
  groups = await roseGroups();
  assert(groups.length === 2, `signature should carry two rose groups after the undo, got ${groups.length}`);
  assert(await button("选择灌木月季").count() === 1 && await button("选择灌木月季 #2").count() === 1, "选择灌木月季 / 选择灌木月季 #2 buttons should both exist");
  assert(await button("移除灌木月季 #2").count() === 1 && await button("用灌木月季 #2刷种").count() === 1, "移除 / 刷种 buttons of the second group should carry the #2 suffix");
  const roseLabels = await page.locator(".plan-label").evaluateAll((nodes) => nodes.map((node) => node.textContent.trim()).filter((text) => text.startsWith("灌木月季")));
  assert(roseLabels.some((text) => text.startsWith("灌木月季 #2")), `plan labels should include 灌木月季 #2 ×N, got ${JSON.stringify(roseLabels)}`);
  // 截图前把第二组的行滚进视口（列表比面板长）：自审要看到「灌木月季 #2」的行名
  await page.locator('input[aria-label="灌木月季 #2数量"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await shot("01-groups");
  console.log(`groups: rows 灌木月季 / 灌木月季 #2 (${groups[1].specimens.length} specimens: ${groups[1].specimens.map((s) => s.id).join(",")}), plan labels ${JSON.stringify(roseLabels)}`);

  // —— b. 多选：点「选择灌木月季 #2」+ ⌘ / Ctrl 点「选择绣球」→ 已选中 2 个对象 → 删除所选 → 撤销 ——
  await button("选择灌木月季 #2").click();
  await page.waitForTimeout(150);
  assert((await cardLabel()) === "已选中灌木月季 #2", `plain click should select 灌木月季 #2, card = ${await cardLabel()}`);
  await button("选择绣球").click({ modifiers: [MOD] });
  await page.waitForTimeout(200);
  assert((await cardLabel()) === "已选中 2 个对象", `${MOD}+click should add 绣球 to the selection, card = ${await cardLabel()}`);
  for (const name of ["左对齐", "水平居中", "右对齐", "上对齐", "垂直居中", "下对齐", "复制所选", "删除所选", "取消加选"]) {
    assert((await button(name).count()) === 1, `multi-selection card should offer 「${name}」`);
  }
  assert(!(await button("水平等距").isEnabled()), "水平等距 should be disabled with 2 objects");
  await page.locator('input[aria-label="灌木月季 #2数量"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await shot("02-multi-select");
  await button("删除所选").click();
  await page.waitForTimeout(250);
  assert((await rowCount("灌木月季 #2")) === 0 && (await rowCount("绣球")) === 0, "删除所选 should remove both rows");
  assert((await cardLabel()) === null, `no selection card after deleting the set, got ${await cardLabel()}`);
  assert((await undoTitle() || "").includes("删除 2 个对象"), `undo label should be 删除 2 个对象, got "${await undoTitle()}"`);
  assert((await status()).includes("已删除 2 个对象"), `status should confirm the deletion, got "${await status()}"`);
  await clickUndo();
  assert((await rowCount("灌木月季 #2")) === 1 && (await rowCount("绣球")) === 1, "one undo should restore both rows");
  groups = await roseGroups();
  assert(groups.length === 2, `both rose groups should be back after the undo, got ${groups.length}`);
  console.log(`multi-select: ${MOD}+click → 已选中 2 个对象, 删除所选 removed 灌木月季 #2 + 绣球, one undo restored both`);

  // —— c. 框选：Shift + 左键从芍药组包围盒外 0.5m 拖过整组 ——
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  const peony = parsePlantGroups(await sig()).find((group) => group.plantId === "peony");
  assert(peony && peony.specimens.length >= 3, `expected a peony group with ≥ 3 specimens, got ${JSON.stringify(peony)}`);
  const xs = peony.specimens.map((s) => s.x);
  const zs = peony.specimens.map((s) => s.z);
  const MARGIN = 0.5;
  const marqueeFrom = project(Math.min(...xs) - MARGIN, Math.min(...zs) - MARGIN);
  const marqueeTo = project(Math.max(...xs) + MARGIN, Math.max(...zs) + MARGIN);
  const signatureBeforeMarquee = await sig();
  const pressed = await probeAt(marqueeFrom.x, marqueeFrom.y);
  assert(pressed.dragging === "false", `the marquee start point must be empty (no object grabbed), got ${JSON.stringify(pressed)}`);
  await page.waitForTimeout(150);
  const midDrag = await dragPointer(marqueeFrom, marqueeTo, {
    held: "Shift",
    onBeforeUp: async () => {
      const box = await page.locator(".marquee-rect").boundingBox();
      const visible = await page.locator(".marquee-rect").isVisible();
      const png = await shot("03-marquee-mid-drag");
      return { box, visible, png };
    }
  });
  assert(midDrag.visible && midDrag.box, ".marquee-rect should be visible mid-drag");
  assert(
    near(midDrag.box.x, Math.min(marqueeFrom.x, marqueeTo.x), 4) && near(midDrag.box.y, Math.min(marqueeFrom.y, marqueeTo.y), 4) &&
      near(midDrag.box.width, Math.abs(marqueeTo.x - marqueeFrom.x), 4) && near(midDrag.box.height, Math.abs(marqueeTo.y - marqueeFrom.y), 4),
    `.marquee-rect ${JSON.stringify(midDrag.box)} should match the pointer rectangle ${JSON.stringify({ from: marqueeFrom, to: marqueeTo })}`
  );
  assert((await page.locator(".marquee-rect").count()) === 0, ".marquee-rect should disappear after the release");
  assert((await sig()) === signatureBeforeMarquee, "a marquee drag must not move any object");
  const marqueeCard = await cardLabel();
  const marqueeMatch = marqueeCard === "已选中芍药" || /^已选中 \d+ 个对象$/.test(marqueeCard || "");
  assert(marqueeMatch, `marquee should select the peony group (已选中芍药) or N objects, got ${marqueeCard}`);
  assert((await head() || "").length > 0, "selection card head should be visible after the marquee");
  const marqueeCount = await page.evaluate(() => {
    const s = window.__garden?.editorStore?.getState?.();
    return s ? 1 + (s.extra?.length || 0) : null;
  });
  await shot("03b-marquee-result");
  console.log(`marquee: Shift+drag ${JSON.stringify(midDrag.box)} → ${marqueeCard}${marqueeCount ? ` (${marqueeCount} items)` : ""}`);

  // —— d. 复制：建造模式「添加平台」→ ⌘D → 两个 platform- 结构，副本偏移 (0.5, 0.5) ——
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await button("建造模式").click();
  await page.waitForTimeout(300);
  await refreshProjector();
  const platformsBefore = parseStructures(await sig()).filter((item) => item.kind === "platform" && item.id.startsWith("platform-"));
  await addAndDrop("添加平台", 3.6, 2.4, "平台");
  const platformsAdded = parseStructures(await sig()).filter((item) => item.kind === "platform" && item.id.startsWith("platform-"));
  assert(platformsAdded.length === platformsBefore.length + 1, `添加平台 should add one platform-, got ${platformsAdded.length}`);
  const original = platformsAdded[platformsAdded.length - 1];
  await page.keyboard.press(`${MOD}+d`);
  await page.waitForTimeout(300);
  const platformsAfter = parseStructures(await sig()).filter((item) => item.kind === "platform" && item.id.startsWith("platform-"));
  assert(platformsAfter.length === platformsAdded.length + 1, `⌘D should add a second platform-, got ${platformsAfter.length}`);
  const copy = platformsAfter.find((item) => !platformsAdded.some((existing) => existing.id === item.id));
  assert(copy && copy.id !== original.id, "the copy should carry a new platform- id");
  assert(near(copy.x, original.x + 0.5, 1e-6) && near(copy.z, original.z + 0.5, 1e-6), `copy should be offset (0.5, 0.5) from ${JSON.stringify(original)}, got ${JSON.stringify(copy)}`);
  assert((await cardLabel()) === "已选中平台副本", `the copy should be selected (已选中平台副本), got ${await cardLabel()}`);
  assert((await undoTitle() || "").includes("复制 1 个对象"), `undo label should be 复制 1 个对象, got "${await undoTitle()}"`);
  await shot("04-duplicate");
  console.log(`duplicate: ${original.id} (${original.x}, ${original.z}) → ${copy.id} (${copy.x}, ${copy.z}), card ${await cardLabel()}`);

  // —— e. 植物刷：选中「灌木月季」组，按住 B 沿西侧向阳花床拖 3m ——
  await page.keyboard.press("Escape");
  await button("种植模式").click();
  await page.waitForTimeout(300);
  await refreshProjector();
  await button("选择灌木月季").click();
  await page.waitForTimeout(150);
  assert((await cardLabel()) === "已选中灌木月季", `选择灌木月季 should select the first group, card = ${await cardLabel()}`);
  const roseBefore = (await roseGroups())[0];
  const brushFrom = project(-5.4, -1.0);
  const brushTo = project(-2.4, -1.0);
  const undoBeforeBrush = await undoTitle();
  await page.keyboard.down("b");
  await page.waitForTimeout(150);
  const brushState = await page.evaluate(() => window.__garden?.interactionStore?.getState().brush ?? null);
  assert(brushState && brushState.groupId === "rose" && !brushState.sticky, `holding B should arm the rose brush, got ${JSON.stringify(brushState)}`);
  assert((await hint()).includes("落株"), `brush hint should replace the view hint, got "${await hint()}"`);
  let brushShot = null;
  try {
    brushShot = await dragPointer(brushFrom, brushTo, {
      onBeforeUp: async () => {
        assert((await scene.getAttribute("data-dragging")) === "true", "a brush stroke should run as a drag session");
        return shot("05-brush-stroke");
      }
    });
  } finally {
    await page.keyboard.up("b");
  }
  await page.waitForTimeout(200);
  assert((await page.evaluate(() => window.__garden?.interactionStore?.getState().brush ?? null)) === null, "releasing B should disarm the brush");
  const roseAfter = (await roseGroups())[0];
  const added = roseAfter.specimens.filter((specimen) => !roseBefore.specimens.some((existing) => existing.id === specimen.id));
  assert(added.length >= 2 && added.length <= 3, `brush stroke should add 2–3 rose specimens, added ${added.length}: ${JSON.stringify(added)}`);
  assert(roseAfter.count === roseBefore.count + added.length, `rose count should grow by ${added.length}, got ${roseBefore.count} → ${roseAfter.count}`);
  for (const specimen of added) {
    assert(inBed(specimen.x, specimen.z), `brushed specimen ${JSON.stringify(specimen)} is outside ${BED.name}`);
    assert(near(specimen.z, -1.0, 0.05), `brushed specimen ${JSON.stringify(specimen)} should sit on the stroke line z=−1.0`);
  }
  const all = roseAfter.specimens;
  for (let i = 0; i < all.length; i += 1) {
    for (let j = i + 1; j < all.length; j += 1) {
      const gap = Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z);
      if (added.includes(all[i]) || added.includes(all[j])) assert(gap >= 0.9 - 1e-6, `brushed specimens too close: ${all[i].id} ↔ ${all[j].id} = ${gap.toFixed(2)} m`);
    }
  }
  const brushUndo = await undoTitle();
  assert((brushUndo || "").includes(`刷种灌木月季（${added.length} 株）`), `undo label should be 刷种灌木月季（${added.length} 株）, got "${brushUndo}"`);
  await shot("05b-brush-result");
  await clickUndo();
  const roseUndone = (await roseGroups())[0];
  assert(roseUndone.specimens.length === roseBefore.specimens.length && roseUndone.count === roseBefore.count, "one undo should remove every brushed specimen");
  assert((await undoTitle()) === undoBeforeBrush, `undo label should fall back to "${undoBeforeBrush}", got "${await undoTitle()}"`);
  console.log(`brush: +${added.length} specimens ${added.map((s) => `${s.id}(${s.x},${s.z})`).join(" ")}, undo "${brushUndo}" removed them all${brushShot ? "" : ""}`);

  // —— f. 回归：撤销到历史为空 → 签名复原；适应花园后重跑 verify-plan-mode 的拟合 / 采样 / 常绿足迹断言 ——
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  for (let i = 0; i < 40 && (await undoEnabled()); i += 1) await clickUndo();
  assert(!(await undoEnabled()), "history should be empty after undoing everything");
  assert((await sig()) === initialSignature, "the document must be back to its initial signature after undoing everything");
  assert((await rowCount("灌木月季 #2")) === 0, "no second rose group should remain");
  await button("适应花园").click();
  await page.waitForTimeout(500);
  await refreshProjector();
  assert(near(camera.zoom, fit.zoom, 0.01), `适应花园 should restore zoom ${fit.zoom}, got ${camera.zoom}`);
  const shotFit = await shot("06-plan-fit");
  const { garden, free } = await assertPlanFit({ page, camera, project, png: shotFit.png, assert });
  // 常绿足迹采样（株心 vs 株间 0.7m 的 5×5 中值）按 1440×1000 的拟合缩放标定（verify-plan-mode 同一规则，≥ 5/7）；
  // 其他视口高度只用于截图自审，缩放不同时只记录可见株数不作断言。
  const canonical = viewport.height === 1000;
  const evergreenVisible = assertEvergreenFootprints({ png: shotFit.png, project, assert: canonical ? assert : () => {} });
  console.log(`plan fit regression: zoom=${camera.zoom} garden=${Math.round(garden.right - garden.left)}x${Math.round(garden.bottom - garden.top)}px free=[${Math.round(free.left)},${Math.round(free.top)}]-[${Math.round(free.right)},${Math.round(free.bottom)}], evergreens ${evergreenVisible}/7${canonical ? "" : " (not asserted: viewport height ≠ 1000)"}`);

  console.log(`verify-advanced-edit: 同物种多组、⌘ / Ctrl 加选与一次删除、Shift 框选、⌘D 复制、植物刷（一笔一条历史）、平面拟合回归 全部通过；截图在 ${outDir}`);
} finally {
  await browser.close();
}
