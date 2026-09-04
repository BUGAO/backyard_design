// 阶段 1 截图自审（记忆规则「改完截图自审」的自动化部分）
//
// 在运行中的工作台里（需要 go run ./cmd/server 与 npm run dev）用 1440×900 视口截取：
//   01 环绕视角  02 俯视（正交平面：右栏收起、网格、整园可见）  03 植株悬停白环（含局部放大）
//   04 attach 模式（点击库按钮后对象跟随指针）  05 从库 HTML5 拖入时的幽灵代理体
//   06 撤销/重做按钮（有历史后撤销可用）  07 快捷键说明  08/09 选中卡（左栏展开=停靠 / 收起=浮动）
// 用法：SHOTS_OUT=dist/verify/shots node scripts/stage1-shots.mjs   （或 npm run verify:shots）
// 只改内存状态，不调用任何保存接口；截图需要人工查看（无叠影、无残留、入口 3 秒可见）。

import { mkdirSync } from "node:fs";

import { chromium } from "playwright";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";
const outDir = process.env.SHOTS_OUT || "dist/verify/shots";
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const notes = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.waitForSelector(".scene-panel canvas", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector(".status-pill")?.textContent === "就绪", null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const shot = (name, options = {}) => page.screenshot({ path: `${outDir}/${name}.png`, ...options });
  const bodyCursor = () => page.evaluate(() => document.body.style.cursor || "");
  const dragging = () => page.evaluate(() => document.querySelector(".scene-panel")?.dataset.dragging);

  // 01 环绕视角
  await shot("01-orbit");

  // 03 悬停白环：在台地区域移动指针直到光标变成 grab（cursor.js 写在 body 上）
  let hover = null;
  for (let y = 300; y <= 460 && !hover; y += 20) {
    for (let x = 400; x <= 1150 && !hover; x += 24) {
      await page.mouse.move(x, y);
      await page.waitForTimeout(30);
      if ((await bodyCursor()) === "grab") hover = { x, y };
    }
  }
  notes.push(`hover point: ${JSON.stringify(hover)}`);
  if (hover) {
    await page.waitForTimeout(120);
    await shot("03-hover-ring");
    await shot("03b-hover-ring-zoom", { clip: { x: hover.x - 160, y: hover.y - 160, width: 320, height: 320 } });
    await page.mouse.move(720, 860);
    await page.waitForTimeout(100);
    notes.push(`cursor after leaving: "${await bodyCursor()}"`);
  }

  // 08 选中卡停靠进左栏：点一株植物
  if (hover) {
    await page.mouse.click(hover.x, hover.y);
    await page.waitForTimeout(200);
    await shot("08-selection-card-docked");
    // 09 左栏收起后选中卡浮在左下
    await page.getByRole("button", { name: "收起左侧面板" }).click();
    await page.waitForTimeout(200);
    await shot("09-selection-card-floating");
    await page.getByRole("button", { name: "展开左侧面板" }).click();
    await page.waitForTimeout(200);
    // 方向键微调 → 产生一条历史，撤销按钮变为可用
    await page.mouse.click(hover.x, hover.y);
    await page.waitForTimeout(150);
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(150);
  }

  // 06 撤销 / 重做按钮（顶栏右侧局部放大）
  const history = await page.locator(".history-controls").boundingBox();
  notes.push(`undo enabled: ${await page.getByRole("button", { name: "撤销" }).isEnabled()}, redo enabled: ${await page.getByRole("button", { name: "重做" }).isEnabled()}`);
  await shot("06-undo-redo");
  if (history) await shot("06b-undo-redo-zoom", { clip: { x: history.x - 30, y: history.y - 10, width: history.width + 60, height: history.height + 20 } });
  await page.getByRole("button", { name: "撤销" }).click();
  await page.waitForTimeout(150);
  notes.push(`after undo → redo enabled: ${await page.getByRole("button", { name: "重做" }).isEnabled()}`);

  // 07 快捷键说明弹层
  await page.getByRole("button", { name: "快捷键" }).click();
  await page.waitForTimeout(200);
  await shot("07-shortcut-legend");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);

  // 04 attach 模式：点击库按钮后对象跟随指针；Esc 取消
  await page.keyboard.press("Escape"); // 清掉选中
  await page.waitForTimeout(100);
  const paletteButton = page.locator(".plant-palette button").first();
  const paletteName = await paletteButton.getAttribute("aria-label");
  await paletteButton.click();
  await page.waitForTimeout(150);
  notes.push(`attach after clicking ${paletteName}: data-dragging=${await dragging()}, cursor="${await bodyCursor()}"`);
  await page.mouse.move(900, 620, { steps: 8 });
  await page.waitForTimeout(200);
  await shot("04-attach-follows-pointer");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  notes.push(`attach cancelled: data-dragging=${await dragging()}, added-then-cancelled plant rows=${await page.locator(".plant-row").count()}`);

  // 05 从库 HTML5 拖入：按住把手拖到画布上（不松手）截幽灵代理体，然后拖回面板上松开（不落下）
  const handle = page.locator(".plant-palette button > .palette-handle").first();
  const handleBox = await handle.boundingBox();
  if (handleBox) {
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(handleBox.x + handleBox.width / 2 + 20, handleBox.y, { steps: 4 });
    await page.mouse.move(880, 560, { steps: 12 });
    await page.waitForTimeout(250);
    notes.push(`palette drag over canvas: is-drop-target=${await page.locator(".scene-panel.is-drop-target").count()}`);
    await shot("05-palette-drag-ghost");
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    notes.push(`after cancelling palette drag: plant rows=${await page.locator(".plant-row").count()}, is-drop-target=${await page.locator(".scene-panel.is-drop-target").count()}`);
  }

  // 02 俯视 = 正交平面：右栏收起、网格、整园可见
  await page.getByRole("button", { name: "俯视视角" }).click();
  await page.waitForSelector('.scene-panel[data-view="top"]', { timeout: 10000 });
  await page.waitForTimeout(800);
  notes.push(`plan: camera=${await page.locator(".scene-panel").getAttribute("data-camera")}, right collapsed=${await page.locator("aside.studio-right.collapsed").count()}`);
  await shot("02-plan");
  // 平面模式下的选中卡（停靠进变窄的左栏）
  const planHit = await (async () => {
    for (let y = 260; y <= 700; y += 24) for (let x = 340; x <= 1400; x += 24) {
      await page.mouse.move(x, y);
      await page.waitForTimeout(25);
      if ((await bodyCursor()) === "grab") return { x, y };
    }
    return null;
  })();
  if (planHit) {
    await page.mouse.click(planHit.x, planHit.y);
    await page.waitForTimeout(200);
    await shot("02b-plan-selection");
  }
  await page.getByRole("button", { name: "环绕视角" }).click();
  await page.waitForTimeout(600);

  console.log(notes.join("\n"));
  console.log(`stage1-shots: screenshots written to ${outDir}`);
} finally {
  await browser.close();
}
