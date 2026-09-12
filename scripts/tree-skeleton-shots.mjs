// 阶段 3 骨架乔木观感自审截图（docs/plans/2026-09-11-stage3/tree-skeleton/）。
//
// 在运行中的工作台里（go run ./cmd/server + npm run dev；建议 GARDEN_DB_PATH 指向 scratch 库）：
//   1. 默认设计「我的后院设计」（scratch 库里没有时用 fixtures.createDefaultState 经 API 建一份：含既有李子树与自定义鸡爪槭）：
//      环绕机位截图 + gl.info（draw calls / 三角形 / programs）+ window.__garden.stats()，对照预算（≤ 300 / ≤ 400k / < 20）；
//      再进平面模式截图；
//   2. 经 API 在内置模板上新建「骨架乔木样例」：maple / osmanthus / crape-myrtle / magnolia 各一株 + 一株自定义乔木，
//      每种 eye（[1.5,1.6,5.5] 看向株心方向）与 close（株心正前方 2.2 m、按株高拉远）两机位，加整体 eye 与平面；
//   3. 截图用 sharp 缩到 1200 px 宽的调色板 PNG（每张 < 600 KB）：DOC_SHOTS 里的 8 张 + metrics.md 进文档目录，
//      其余机位 + metrics.json 进 dist/verify/tree-skeleton/。
// 用法：npm run shots:skeleton   （GARDEN_VERIFY_URL / GARDEN_API_URL 改地址；SKELETON_SHOTS_OUT / SKELETON_EXTRA_OUT 改输出目录；
//       SKELETON_KEEP=1 保留样例设计）。退出码：预算超标或截图缺失时为 1。

import { existsSync, mkdirSync, writeFileSync } from "node:fs";

import { chromium } from "playwright";
import sharp from "sharp";

import { createDefaultState } from "../src/features/design-workbench/fixtures.js";
import { enterPlanMode, openWorkbench, parsePlants } from "./lib/garden-verify.mjs";
import { BUILTIN_TEMPLATE_ID, DEFAULT_DESIGN_NAME, EYE_CAMERA, elevatedCloseup } from "./model-fidelity-shots.mjs";
import { BUDGET, budgetChecks } from "./species-gallery.mjs";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";
const apiUrl = process.env.GARDEN_API_URL || new URL("api/", baseUrl).toString();
const outDir = process.env.SKELETON_SHOTS_OUT || "docs/plans/2026-09-11-stage3/tree-skeleton";
// 文档只留 8 张（≤ 600 KB 各）；其余机位与 metrics.json 写到 extraDir
const extraDir = process.env.SKELETON_EXTRA_OUT || "dist/verify/tree-skeleton";
const keepSample = process.env.SKELETON_KEEP === "1";
export const DOC_SHOTS = ["default-orbit", "default-eye-plum", "close-maple", "close-osmanthus", "close-crape-myrtle", "close-magnolia", "eye-crape-myrtle", "sample-plan"];

export const SAMPLE_DESIGN_NAME = "骨架乔木样例";
// 四种乔木在下层草坪排成一排（z = 1.6，间距 3.2 m：特写机位在 +Z 侧 4–7 m 处，不会站进邻树冠层），
// 模板自带的李子树在台地上（0, -2），自定义乔木（2.6 m 高、1.6 m 冠幅）在李子树旁
export const SAMPLE_PLANTS = [
  { plantId: "maple", zoneId: "lower-lawn-edge", color: "#b34f5c", positions: [[-4.8, 1.6]] },
  { plantId: "osmanthus", zoneId: "lower-lawn-edge", color: "#e8c26a", positions: [[-1.6, 1.6]] },
  { plantId: "crape-myrtle", zoneId: "lower-lawn-edge", color: "#d271a8", positions: [[1.6, 1.6]] },
  { plantId: "magnolia", zoneId: "lower-lawn-edge", color: "#f0e3ef", positions: [[4.8, 1.6]] },
  { plantId: "custom-tree", zoneId: "plum-shade", color: "#7fa86a", positions: [[2.6, -2.7]] }
];
export const CUSTOM_TREE = { id: "custom-tree", name: "自定义乔木", type: "tree", zoneId: "plum-shade", count: 1, color: "#7fa86a", light: "partial-shade", water: "medium", ph: "neutral", maintenance: "low", matureHeightM: 2.6, matureSpreadM: 1.6, spacingM: 1.6, interestMonths: [5, 6, 9] };

function selections() {
  return SAMPLE_PLANTS.map((group) => ({
    plantId: group.plantId,
    zoneId: group.zoneId,
    x: group.positions[0][0],
    z: group.positions[0][1],
    count: group.positions.length,
    color: group.color,
    enabled: true,
    specimens: group.positions.map(([x, z], index) => ({ id: `${group.plantId}-${index + 1}`, x, z }))
  }));
}

async function api(path, options = {}) {
  const response = await fetch(new URL(path, apiUrl), { headers: { "content-type": "application/json" }, ...options });
  if (!response.ok) throw new Error(`${options.method || "GET"} ${path} → ${response.status} ${await response.text()}`);
  return response.json();
}

async function removeDesignsNamed(name) {
  for (const design of await api("designs")) if (design.name === name) await api(`designs/${design.id}`, { method: "DELETE" });
}

async function ensureDefaultDesign() {
  const designs = await api("designs");
  if (designs.some((design) => design.name === DEFAULT_DESIGN_NAME)) return false;
  await api("designs", { method: "POST", body: JSON.stringify({ name: DEFAULT_DESIGN_NAME, state: createDefaultState() }) });
  return true;
}

async function createSampleDesign() {
  const state = createDefaultState();
  return api("designs", {
    method: "POST",
    body: JSON.stringify({ name: SAMPLE_DESIGN_NAME, state: { templateId: BUILTIN_TEMPLATE_ID, plants: selections(), customPlants: [CUSTOM_TREE], style: state.style } })
  });
}

const fmt = (value) => (typeof value === "number" ? value.toLocaleString("en-US") : String(value ?? "—"));

export function metricsMarkdown({ views, checks, errors, notes }) {
  const lines = ["# 阶段 3 骨架乔木：指标", "", `生成：${new Date().toISOString()}（scripts/tree-skeleton-shots.mjs）`, ""];
  lines.push("| 设计 / 机位 | draw calls | 三角形 | programs(gl) | 实例 | 部件 | 贴图数 / MiB |", "|---|---:|---:|---:|---:|---:|---:|");
  for (const [label, info] of Object.entries(views)) {
    const plants = info?.plants || {};
    const mib = plants.textures?.bytes != null ? (plants.textures.bytes / 1024 / 1024).toFixed(1) : "—";
    lines.push(`| ${label} | ${fmt(info?.calls)} | ${fmt(info?.triangles)} | ${fmt(info?.programs)} | ${fmt(plants.instances)} | ${fmt(plants.parts)} | ${fmt(plants.textures?.count)} / ${mib} |`);
  }
  lines.push("", `预算：draw calls ≤ ${BUDGET.calls}、三角形 ≤ ${fmt(BUDGET.triangles)}、程序 < ${BUDGET.programs}（只核默认设计环绕视角；平面模式的 programs 是累计缓存，只作记录）。`, "");
  lines.push("| 检查 | 值 | 上限 | 结果 |", "|---|---:|---:|---|");
  for (const check of checks) lines.push(`| ${check.label} | ${fmt(check.value)} | ${fmt(check.limit)} | ${check.ok ? "PASS" : "FAIL"} |`);
  lines.push("", "## 控制台错误 / 警告", "", errors.length ? errors.map((error) => `- ${error}`).join("\n") : "无。", "", "## 备注", "", notes.map((note) => `- ${note}`).join("\n"));
  return `${lines.join("\n")}\n`;
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  mkdirSync(extraDir, { recursive: true });
  const notes = [];
  const views = {};
  const errors = [];
  const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
  const shots = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") errors.push(`${message.type()}: ${message.text()}`);
    });
    const shot = async (name) => {
      const buffer = await page.screenshot();
      const path = `${DOC_SHOTS.includes(name) ? outDir : extraDir}/${name}.png`;
      await sharp(buffer).resize({ width: 1200 }).png({ palette: true, quality: 90, compressionLevel: 9 }).toFile(path);
      shots.push(path);
      return path;
    };
    const readGl = () =>
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const bridge = window.__garden?.bridgeRef?.current?.get?.();
            if (!bridge?.gl) return resolve(null);
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                const { render, programs } = bridge.gl.info;
                resolve({ calls: render.calls, triangles: render.triangles, programs: programs?.length ?? null, plants: window.__garden.stats?.() ?? null });
              })
            );
          })
      );
    // 骨架 glb 经 Suspense 异步装载：等三角形数连续两次不变（最多 8 s）
    const settle = async () => {
      let last = null;
      for (let attempt = 0; attempt < 16; attempt += 1) {
        await page.waitForTimeout(500);
        const info = await readGl();
        if (info && last && info.triangles === last.triangles && info.calls === last.calls) return info;
        last = info;
      }
      return last;
    };
    const readMetrics = async (label) => {
      const info = await settle();
      views[label] = info;
      notes.push(`${label}: ${JSON.stringify(info)}`);
      return info;
    };
    const lookAt = async (position, target) => {
      await page.evaluate(
        ([position, target]) => {
          const bridge = window.__garden?.bridgeRef?.current?.get?.();
          if (!bridge?.camera) throw new Error("no camera bridge");
          bridge.camera.position.set(...position);
          if (bridge.controls) {
            bridge.controls.target.set(...target);
            bridge.controls.update();
          } else bridge.camera.lookAt(...target);
        },
        [position, target]
      );
      await page.waitForTimeout(600);
    };
    const selectDesign = async (name) => {
      const select = page.locator('select[aria-label="选择设计"]');
      const options = await select.locator("option").allTextContents();
      if (!options.includes(name)) return false;
      const current = await select.evaluate((el) => el.options[el.selectedIndex]?.textContent || "");
      if (current !== name) {
        await select.selectOption({ label: name });
        await page.waitForTimeout(1800);
      }
      return true;
    };
    const orbit = async () => {
      await page.getByRole("button", { name: "环绕视角" }).click();
      await page.waitForTimeout(900);
    };
    const readPlants = async () => parsePlants(await page.evaluate(() => document.querySelector(".scene-panel").dataset.sceneSignature));

    // —— 1. 默认设计 ——
    await removeDesignsNamed(SAMPLE_DESIGN_NAME);
    if (await ensureDefaultDesign()) notes.push("default design created from fixtures.createDefaultState()");
    const catalog = await api("plants");
    await openWorkbench(page, baseUrl, { settleMs: 2500 });
    if (!(await selectDesign(DEFAULT_DESIGN_NAME))) throw new Error(`default design "${DEFAULT_DESIGN_NAME}" not listed`);
    await orbit();
    await readMetrics("default/orbit");
    await shot("default-orbit");
    await lookAt([0.4, 1.7, 4.2], [0.3, 1.4, -2]);
    await readMetrics("default/eye-plum");
    await shot("default-eye-plum");
    await enterPlanMode(page, { settleMs: 1200 });
    await readMetrics("default/plan");
    await shot("default-plan");

    // —— 2. 样例设计 ——
    const sample = await createSampleDesign();
    notes.push(`sample design ${sample.id} created on ${BUILTIN_TEMPLATE_ID}`);
    await openWorkbench(page, baseUrl, { settleMs: 2500 });
    if (!(await selectDesign(SAMPLE_DESIGN_NAME))) throw new Error("sample design not listed after creation");
    const placed = await readPlants();
    for (const group of SAMPLE_PLANTS) {
      const count = placed[group.plantId]?.specimens?.length ?? 0;
      if (count !== group.positions.length) throw new Error(`${group.plantId} has ${count} specimens in the scene, expected ${group.positions.length}`);
    }
    await orbit();
    await lookAt(EYE_CAMERA.position, EYE_CAMERA.target);
    await readMetrics("sample/eye");
    await shot("sample-eye");
    for (const group of SAMPLE_PLANTS) {
      const plant = catalog.find((item) => item.id === group.plantId) || { ...CUSTOM_TREE };
      const specimen = placed[group.plantId].specimens[0];
      const close = elevatedCloseup(plant, specimen);
      await lookAt(close.position, close.target);
      await readMetrics(`sample/close-${group.plantId}`);
      await shot(`close-${group.plantId}`);
      // eye：人眼高度（1.6 m）站在株前右侧，距离按株高拉远（3 m 树约 5 m），看向冠层中部
      const eyeDistance = Math.max(4, close.height * 1.7);
      const lift = specimen.z <= 0.15 ? 0.82 : 0;
      await lookAt([specimen.x + eyeDistance * 0.35, 1.6 + lift, specimen.z + eyeDistance * 0.94], [specimen.x, close.height * 0.55 + lift, specimen.z]);
      await readMetrics(`sample/eye-${group.plantId}`);
      await shot(`eye-${group.plantId}`);
    }
    await enterPlanMode(page, { settleMs: 1200 });
    await readMetrics("sample/plan");
    await shot("sample-plan");

    const checks = budgetChecks({ orbit: views["default/orbit"], plan: views["default/plan"] });
    writeFileSync(`${outDir}/metrics.md`, metricsMarkdown({ views, checks, errors, notes }));
    writeFileSync(`${extraDir}/metrics.json`, JSON.stringify({ views, checks, errors, notes }, null, 2));
    console.log(notes.join("\n"));
    for (const check of checks) console.log(`${check.ok ? "PASS" : "FAIL"} ${check.label}: ${check.value} (limit ${check.limit})`);
    if (errors.length) console.log(`console errors/warnings (${errors.length}):\n${errors.slice(0, 20).join("\n")}`);
    const failed = checks.filter((check) => !check.ok);
    const missing = shots.filter((path) => !existsSync(path));
    if (failed.length || missing.length) {
      console.error(`tree-skeleton-shots: ${failed.length} budget failure(s), ${missing.length} missing shot(s)`);
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    if (!keepSample) await removeDesignsNamed(SAMPLE_DESIGN_NAME).catch((error) => console.error(`cleanup failed: ${error}`));
  }
}

const invokedDirectly = process.argv[1] && new URL(`file://${process.argv[1]}`).pathname === new URL(import.meta.url).pathname;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
