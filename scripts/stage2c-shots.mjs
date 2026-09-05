// 阶段 2C 基础截图自审（记忆规则「改完截图自审」的自动化部分）
//
// 在运行中的工作台里（需要 go run ./cmd/server 与 npm run dev）用 1440×900 视口截取默认设计：
//   01 环绕视角（太阳光 / 阴影 / PMREM 环境 / 程序化地面 / 接触阴影贴片）   02 正面视角
//   03 平面视角（纸底 + 网格 + 足迹）                                     04 「平面符号」（叶片隐藏）
//   05 绣球特写  06 薰衣草特写  07 鸡爪槭特写  08 现有李子树特写（tree-round 配方）
// 同时把 gl.info（draw calls / 三角形）与 window.__garden.stats()（实例 / 部件 / 贴图 / 着色器程序）写进
// metrics.json，供迭代报告记录预算（默认设计 ≤ 300 draw calls、≤ 400k 三角形、< 20 程序）。
// 用法：SHOTS_OUT=dist/verify/shots-2c-foundation node scripts/stage2c-shots.mjs
// 只改内存状态（相机），不调用任何保存接口；截图需要人工查看（无叠影、物种可辨、平面足迹齐全）。

import { mkdirSync, writeFileSync } from "node:fs";

import { chromium } from "playwright";

import { enterPlanMode, openWorkbench, parsePlants, readCamera } from "./lib/garden-verify.mjs";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";
const outDir = process.env.SHOTS_OUT || "dist/verify/shots-2c-foundation";
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
const notes = [];
const metrics = {};
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") errors.push(`${message.type()}: ${message.text()}`);
  });
  await openWorkbench(page, baseUrl, { settleMs: 2500 });
  const shot = (name, options = {}) => page.screenshot({ path: `${outDir}/${name}.png`, ...options });

  // 渲染统计：gl.info（每帧重置，读取前先等一帧）+ 植物预算
  const readMetrics = async (label) => {
    const info = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const bridge = window.__garden?.bridgeRef?.current?.get?.();
          if (!bridge?.gl) return resolve(null);
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              const { render, memory, programs } = bridge.gl.info;
              const stats = window.__garden.stats?.();
              resolve({
                calls: render.calls,
                triangles: render.triangles,
                points: render.points,
                lines: render.lines,
                geometries: memory.geometries,
                textures: memory.textures,
                programs: programs?.length ?? null,
                plants: stats
              });
            });
          });
        })
    );
    metrics[label] = info;
    notes.push(`${label}: ${JSON.stringify(info)}`);
    return info;
  };

  // 环绕相机定位：position / target（世界米）→ 直接写透视相机与 OrbitControls
  const lookAt = async (position, target) => {
    await page.evaluate(
      ([position, target]) => {
        const bridge = window.__garden?.bridgeRef?.current?.get?.();
        if (!bridge?.camera) throw new Error("no camera bridge");
        bridge.camera.position.set(...position);
        if (bridge.controls) {
          bridge.controls.target.set(...target);
          bridge.controls.update();
        } else {
          bridge.camera.lookAt(...target);
        }
      },
      [position, target]
    );
    await page.waitForTimeout(700);
  };

  const signature = await page.evaluate(() => document.querySelector(".scene-panel").dataset.sceneSignature);
  const plants = parsePlants(signature);
  notes.push(`plants: ${Object.keys(plants).join(", ")}`);

  // 01 环绕视角
  await shot("01-orbit-default");
  await readMetrics("orbit");
  notes.push(`orbit camera: ${JSON.stringify(await readCamera(page))}`);

  // 02 正面视角
  await page.getByRole("button", { name: "正面视角" }).click();
  await page.waitForTimeout(900);
  await shot("02-front-default");
  await readMetrics("front");

  // 05–08 特写：绣球 / 薰衣草 / 鸡爪槭 / 现有李子树（位置来自 data-scene-signature；找不到就跳过）
  await page.getByRole("button", { name: "环绕视角" }).click();
  await page.waitForTimeout(900);
  const closeups = [
    // 特写相机：眼点在株心东南方、略高于株高，注视点取株高一半 → 整株（含顶部花序）都在画面里
    { name: "05-closeup-hydrangea", id: "hydrangea", eye: [2.2, 2.0, 2.5], look: 0.7 },
    { name: "05b-eyelevel-hydrangea", id: "hydrangea", eye: [1.4, 1.35, 1.6], look: 1.0 },
    // 俯角看冠顶：球形花序（mophead）铺在冠面上部
    { name: "05c-canopy-hydrangea", id: "hydrangea", eye: [1.0, 2.6, 2.0], look: 1.15 },
    { name: "09-closeup-rose", id: "rose", eye: [2.0, 1.9, 2.3], look: 0.6 },
    { name: "10-closeup-peony", id: "peony", eye: [1.7, 1.5, 2.0], look: 0.45 },
    { name: "11-closeup-grass", id: "grass", eye: [2.6, 1.4, 3.0], look: 0.4 }
  ];
  const readPlants = async () => parsePlants(await page.evaluate(() => document.querySelector(".scene-panel").dataset.sceneSignature));
  const closeupOf = async (closeup, source = plants) => {
    const group = source[closeup.id];
    const specimen = group?.specimens?.[0];
    if (!specimen) {
      notes.push(`${closeup.name}: no ${closeup.id} in design, skipped`);
      return false;
    }
    await lookAt([specimen.x + closeup.eye[0], closeup.eye[1], specimen.z + closeup.eye[2]], [specimen.x, closeup.look, specimen.z]);
    await shot(closeup.name);
    await readMetrics(closeup.name);
    return true;
  };
  for (const closeup of closeups) await closeupOf(closeup);
  // 现有乔木（模板 structures 里 kind=tree）：默认模板的李子树在 (0, -3.2) 附近，从签名的结构段取第一棵 tree
  const tree = await page.evaluate(() => {
    const raw = document.querySelector(".scene-panel").dataset.sceneSignature || "";
    const structures = (raw.split("§")[1] || "").split("|");
    for (const item of structures) {
      const [id, kind, x, z] = item.split(":");
      if (kind === "tree") return { id, x: Number(x), z: Number(z) };
    }
    return null;
  });
  if (tree) {
    await lookAt([tree.x + 5.5, 3.2, tree.z + 6.5], [tree.x, 1.8, tree.z]);
    await shot("08-closeup-existing-tree");
    await readMetrics("existing-tree");
  } else {
    notes.push("08: no existing tree structure in template, skipped");
  }

  // 03 / 04 平面视角：overlay 与 symbols
  const fit = await enterPlanMode(page, { settleMs: 900 });
  await page.locator(".plan-label").first().waitFor({ state: "visible", timeout: 8000 });
  await page.waitForTimeout(400);
  notes.push(`plan: zoom=${fit.zoom} labels=${await page.locator(".plan-label").count()}`);
  await shot("03-plan-overlay");
  await readMetrics("plan");
  await page.getByRole("button", { name: "平面符号" }).click();
  await page.waitForTimeout(500);
  await shot("04-plan-symbols");
  await readMetrics("plan-symbols");
  await page.getByRole("button", { name: "平面符号" }).click();
  await page.waitForTimeout(300);

  // 12–15 三个样例物种 + glTF 蕨：默认设计没有薰衣草 / 鸡爪槭 / 观赏蕨，在平面模式下经库按钮 attach 落到下层草坪
  //（x 1.6..3.6 / z 1.9..2.4 是空白带，见 stage2a-shots），只改内存状态，不保存。
  const canvas = await page.locator(".scene-panel canvas").first().boundingBox();
  const camera = await readCamera(page);
  const project = (x, z) => ({
    x: canvas.x + canvas.width / 2 + (x - camera.target[0]) * camera.zoom,
    y: canvas.y + canvas.height / 2 + (z - camera.target[2]) * camera.zoom
  });
  const additions = [
    { id: "lavender", label: "薰衣草", at: [2.0, 2.15] },
    { id: "maple", label: "鸡爪槭", at: [-3.2, 2.1] },
    { id: "fern", label: "观赏蕨", at: [3.4, 2.15] }
  ];
  for (const add of additions) {
    const search = page.getByPlaceholder("搜索植物库");
    await search.fill(add.label);
    await page.waitForTimeout(200);
    const button = page.getByRole("button", { name: `添加${add.label}` });
    if ((await button.count()) === 0) {
      notes.push(`add ${add.id}: no palette button 添加${add.label}`);
      continue;
    }
    await button.first().click();
    await page.waitForTimeout(150);
    const point = project(add.at[0], add.at[1]);
    await page.mouse.move(point.x, point.y);
    await page.waitForTimeout(120);
    await page.mouse.down();
    await page.waitForTimeout(40);
    await page.mouse.up();
    await page.waitForTimeout(400);
    await search.fill("");
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const added = await readPlants();
  notes.push(`after additions: ${Object.keys(added).join(", ")}`);
  await page.waitForTimeout(600);
  await shot("12-plan-with-samples");
  await readMetrics("plan-with-samples");

  await page.getByRole("button", { name: "环绕视角" }).click();
  await page.waitForTimeout(1500);
  await shot("13-orbit-with-samples");
  await readMetrics("orbit-with-samples");
  // 薰衣草从西南侧看（东南侧被 z=3.2 的观赏草行挡住）
  await closeupOf({ name: "14-closeup-lavender", id: "lavender", eye: [-1.5, 0.95, 1.1], look: 0.3 }, added);
  await closeupOf({ name: "15-closeup-maple", id: "maple", eye: [5.0, 3.4, 5.6], look: 1.5 }, added);
  // glTF 蕨（Suspense 加载）：多等一会儿再截
  await page.waitForTimeout(1500);
  await closeupOf({ name: "16-closeup-fern-gltf", id: "fern", eye: [1.6, 1.0, 1.9], look: 0.3 }, added);

  metrics.errors = errors;
  writeFileSync(`${outDir}/metrics.json`, JSON.stringify(metrics, null, 2));
  console.log(notes.join("\n"));
  if (errors.length) console.log(`console errors/warnings (${errors.length}):\n${errors.slice(0, 20).join("\n")}`);
  console.log(`stage2c-shots: screenshots written to ${outDir}`);
} finally {
  await browser.close();
}
