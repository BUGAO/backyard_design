// 阶段 2C 验收截图（03-plant-fidelity-design.md 第 6 节：before/after 对比 + 预算 + 离线断言）。
//
// 在运行中的工作台里（需要 go run ./cmd/server 与 npm run dev；建议 GARDEN_DB_PATH 指向 scratch 库）：
//   1. 默认设计「我的后院设计」：orbit（工作台默认机位）/ eye / plan（程序数按新开页面的环绕视角计）；
//   2. 经 API 在内置模板上新建「保真度样例」设计：绣球 ×3（李子树半阴床）、薰衣草 ×6（挡土墙沿）、鸡爪槭 ×1（西侧向阳床）；
//      机位 eye（[1.5, 1.6, 5.5] 注视 [0.5, 0.7, -0.6]）、close（每物种特写：株心正前方 2.2 m、高 1.3 m，按株高缩放，
//      按台地抬高）、plan（正交平面）；
//   3. 每个机位读 gl.info.render.{calls,triangles}、gl.info.memory.{geometries,textures}、gl.info.programs.length 与
//      window.__garden.stats()（实例 / 部件 / 贴图字节 / 着色器程序），对照预算（≤ 300 calls、≤ 400k 三角形、≤ 64 MiB 贴图、< 20 程序）；
//   4. page.on("request") 记录所有非 127.0.0.1 / localhost 主机的请求，出现即失败（无 CDN HDR / 字体 / 解码器）；
//   5. 输出 docs/plans/2026-09-04-stage2/model-fidelity/{after/*.png, contact-sheet.png, metrics.md}
//      （before/ 由阶段 1 预先放入 01-orbit.png 与 02-plan.png，联络表上排 before、下排 after）。
// 只改内存中的相机；样例设计经 API 写入 scratch 库（重跑时先删除同名旧设计，结束时也删除；FIDELITY_KEEP=1 保留）。
// 用法：npm run shots:fidelity   （FIDELITY_OUT=… 改输出目录；GARDEN_VERIFY_URL / GARDEN_API_URL 改地址）
// 退出码：预算超标、出现外部请求或截图缺失时为 1。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

import { chromium } from "playwright";
import { PNG } from "pngjs";

import { enterPlanMode, openWorkbench, parsePlants, readCamera } from "./lib/garden-verify.mjs";
import { BUDGET, blitScaled, budgetChecks, closeupCamera } from "./species-gallery.mjs";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";
const apiUrl = process.env.GARDEN_API_URL || new URL("api/", baseUrl).toString();
const outDir = process.env.FIDELITY_OUT || "docs/plans/2026-09-04-stage2/model-fidelity";
// 样例设计默认在结束时删除（工作台总是打开最新设计，留着会让后续 verify:* 脚本打开样例而不是默认设计）；FIDELITY_KEEP=1 保留。
const keepSample = process.env.FIDELITY_KEEP === "1";

export const SAMPLE_DESIGN_NAME = "保真度样例";
export const DEFAULT_DESIGN_NAME = "我的后院设计";
export const BUILTIN_TEMPLATE_ID = "south-backyard-v1";
export const EYE_CAMERA = { position: [1.5, 1.6, 5.5], target: [0.5, 0.7, -0.6] };
// 内置模板：上层台地（z ≤ 0.15）抬高 0.82 m，其余地面 0 m（catalog.go Terraces）。
export const TERRACE = { elevation: 0.82, maxZ: 0.15 };
// 联络表：每格 1440×900 → 720×450，上排 before、下排 after。
const SHEET = { factor: 2, gap: 8 };

// 样例布置：株位避开李子树根区（r 0.72）、中央台阶净空与台阶下平台。
export const SAMPLE_PLANTS = [
  { plantId: "hydrangea", zoneId: "plum-shade", color: "#7fa8d6", positions: [[1.3, -2.9], [-1.3, -2.9], [0, -1.15]] },
  { plantId: "lavender", zoneId: "retaining-wall-edge", color: "#9a7fd1", positions: [[2.1, 1.25], [3.3, 1.25], [4.5, 1.25], [-2.1, 1.25], [-3.3, 1.25], [-4.5, 1.25]] },
  { plantId: "maple", zoneId: "sunny-side-beds", color: "#b34f5c", positions: [[-4.0, -0.7]] }
];

export function samplePlantSelections(sample = SAMPLE_PLANTS) {
  return sample.map((group) => ({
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

export function groundElevation(z, terrace = TERRACE) {
  return z <= terrace.maxZ ? terrace.elevation : 0;
}

// 特写机位：沿用物种画廊的 closeupCamera，再按台地抬高眼点与注视点。
export function elevatedCloseup(plant, specimen, terrace = TERRACE) {
  const camera = closeupCamera(plant, specimen);
  const lift = groundElevation(specimen.z, terrace);
  return { ...camera, position: [camera.position[0], camera.position[1] + lift, camera.position[2]], target: [camera.target[0], camera.target[1] + lift, camera.target[2]] };
}

// before/after 联络表：cells = [{ file }]，按 cols 排；缺文件的格子留深灰。
export function buildContactSheet(rows, { factor = SHEET.factor, gap = SHEET.gap, cellWidth = 1440, cellHeight = 900 } = {}) {
  const cw = Math.floor(cellWidth / factor);
  const ch = Math.floor(cellHeight / factor);
  const cols = Math.max(...rows.map((row) => row.length));
  const sheet = new PNG({ width: cols * (cw + gap) + gap, height: rows.length * (ch + gap) + gap });
  sheet.data.fill(24);
  for (let i = 3; i < sheet.data.length; i += 4) sheet.data[i] = 255;
  rows.forEach((row, r) => {
    row.forEach((file, c) => {
      if (!file || !existsSync(file)) return;
      const png = PNG.sync.read(readFileSync(file));
      const dx = gap + c * (cw + gap);
      const dy = gap + r * (ch + gap);
      // blitScaled 只处理正方形块：分两块（左 900×900 + 右 540×900 的下取整）拼满 1440×900
      const size = Math.min(png.height, cellHeight);
      blitScaled(sheet, png, { sx: 0, sy: 0, size, factor, dx, dy });
      const rest = Math.min(png.width, cellWidth) - size;
      if (rest > 0) blitScaled(sheet, png, { sx: size, sy: 0, size: rest, factor, dx: dx + Math.floor(size / factor), dy });
    });
  });
  return sheet;
}

function fmt(value) {
  return typeof value === "number" ? value.toLocaleString("en-US") : String(value ?? "—");
}

export function metricsMarkdown({ views, checks, externalRequests, errors, notes, budget = BUDGET }) {
  const lines = [];
  lines.push("# 阶段 2C 保真度验收指标", "", `生成：${new Date().toISOString()}（scripts/model-fidelity-shots.mjs）`, "");
  lines.push("## 机位指标", "");
  lines.push("| 设计 / 机位 | draw calls | 三角形 | geometries | textures(gl) | programs(gl) | 实例 | 部件 | 贴图数 / MiB | 程序(stats) |");
  lines.push("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (const [label, info] of Object.entries(views)) {
    if (!info) {
      lines.push(`| ${label} | — | — | — | — | — | — | — | — | — |`);
      continue;
    }
    const plants = info.plants || {};
    const mib = plants.textures?.bytes != null ? (plants.textures.bytes / 1024 / 1024).toFixed(1) : "—";
    lines.push(`| ${label} | ${fmt(info.calls)} | ${fmt(info.triangles)} | ${fmt(info.geometries)} | ${fmt(info.textures)} | ${fmt(info.programs)} | ${fmt(plants.instances)} | ${fmt(plants.parts)} | ${fmt(plants.textures?.count)} / ${mib} | ${fmt(plants.programs)} |`);
  }
  lines.push("", "## 预算核对（默认设计）", "");
  lines.push(`预算：draw calls ≤ ${budget.calls}（目标 ≤ ${budget.callsTarget}）、三角形 ≤ ${fmt(budget.triangles)}、贴图 ≤ ${budget.textureBytes / 1024 / 1024} MiB、程序 < ${budget.programs}。`, "");
  lines.push("程序数只核环绕视角：gl.info.programs 是渲染器的累计缓存，进平面模式后同一批材质再各编译一份无雾 / 无阴影变体（外加平面符号的 Line 材质，约 +10），所以「plan」行的 programs 只作记录。46 种同场的贴图预算见 dist/verify/species/metrics.md（npm run shots:species）。", "");
  lines.push("| 检查 | 值 | 上限 | 结果 |", "|---|---:|---:|---|");
  for (const check of checks) lines.push(`| ${check.label} | ${fmt(check.value)} | ${fmt(check.limit)} | ${check.ok ? "PASS" : "FAIL"} |`);
  lines.push("", "## 离线断言", "");
  lines.push(externalRequests.length ? `FAIL：出现 ${externalRequests.length} 个外部请求：\n${externalRequests.map((url) => `- ${url}`).join("\n")}` : "PASS：装载与截图全程没有 127.0.0.1 / localhost 以外的请求。");
  lines.push("", "## 控制台错误 / 警告", "");
  lines.push(errors.length ? errors.map((error) => `- ${error}`).join("\n") : "无。");
  lines.push("", "## 备注", "");
  lines.push(notes.map((note) => `- ${note}`).join("\n"));
  return `${lines.join("\n")}\n`;
}

// —— 主流程 ——

async function api(path, options = {}) {
  const response = await fetch(new URL(path, apiUrl), { headers: { "content-type": "application/json" }, ...options });
  if (!response.ok) throw new Error(`${options.method || "GET"} ${path} → ${response.status} ${await response.text()}`);
  return response.json();
}

async function removeSampleDesign() {
  for (const design of await api("designs")) {
    if (design.name === SAMPLE_DESIGN_NAME) await api(`designs/${design.id}`, { method: "DELETE" });
  }
}

async function createSampleDesign() {
  const designs = await api("designs");
  const reference = designs.find((design) => design.name === DEFAULT_DESIGN_NAME);
  const style = reference?.state?.style || { mood: "", palette: "", maintenance: "" };
  return api("designs", {
    method: "POST",
    body: JSON.stringify({ name: SAMPLE_DESIGN_NAME, state: { templateId: BUILTIN_TEMPLATE_ID, plants: samplePlantSelections(), customPlants: [], style } })
  });
}

async function main() {
  const afterDir = `${outDir}/after`;
  mkdirSync(afterDir, { recursive: true });
  const notes = [];
  const views = {};
  const errors = [];
  const externalRequests = new Set();
  const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") errors.push(`${message.type()}: ${message.text()}`);
    });
    page.on("request", (request) => {
      const host = new URL(request.url()).hostname;
      if (host && host !== "127.0.0.1" && host !== "localhost") externalRequests.add(request.url());
    });
    const shot = async (name) => {
      const path = `${afterDir}/${name}.png`;
      await page.screenshot({ path });
      return path;
    };

    // gl.info 每帧重置：等两帧再读
    const readMetrics = async (label) => {
      const info = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const bridge = window.__garden?.bridgeRef?.current?.get?.();
            if (!bridge?.gl) return resolve(null);
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                const { render, memory, programs } = bridge.gl.info;
                resolve({
                  calls: render.calls,
                  triangles: render.triangles,
                  geometries: memory.geometries,
                  textures: memory.textures,
                  programs: programs?.length ?? null,
                  plants: window.__garden.stats?.() ?? null
                });
              });
            });
          })
      );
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
          } else {
            bridge.camera.lookAt(...target);
          }
        },
        [position, target]
      );
      await page.waitForTimeout(700);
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

    // —— 1. 默认设计（先量：gl.info.programs 是渲染器的累计缓存，要在新开的页面、进平面模式之前读环绕视角）——
    await removeSampleDesign();
    const catalog = await api("plants");
    await openWorkbench(page, baseUrl, { settleMs: 2500 });
    if (!(await selectDesign(DEFAULT_DESIGN_NAME))) throw new Error(`model-fidelity-shots: default design "${DEFAULT_DESIGN_NAME}" not listed`);
    await orbit();
    notes.push(`default orbit camera: ${JSON.stringify(await readCamera(page))}`);
    await shot("default-orbit");
    await readMetrics("default/orbit");
    await lookAt(EYE_CAMERA.position, EYE_CAMERA.target);
    await shot("default-eye");
    await readMetrics("default/eye");
    const defaultFit = await enterPlanMode(page, { settleMs: 1200 });
    await page.locator(".plan-label").first().waitFor({ state: "visible", timeout: 8000 });
    await page.waitForTimeout(400);
    notes.push(`default plan: zoom=${defaultFit.zoom} labels=${await page.locator(".plan-label").count()}`);
    await shot("default-plan");
    await readMetrics("default/plan");

    // —— 2. 样例设计（新建后重新装载页面：程序缓存归零、最新设计即样例）——
    const sample = await createSampleDesign();
    notes.push(`sample design ${sample.id} created on ${BUILTIN_TEMPLATE_ID}`);
    await openWorkbench(page, baseUrl, { settleMs: 2500 });
    if (!(await selectDesign(SAMPLE_DESIGN_NAME))) throw new Error("model-fidelity-shots: sample design not listed after creation");
    const placed = await readPlants();
    for (const group of SAMPLE_PLANTS) {
      const count = placed[group.plantId]?.specimens?.length ?? 0;
      if (count !== group.positions.length) throw new Error(`model-fidelity-shots: ${group.plantId} has ${count} specimens in the scene, expected ${group.positions.length}`);
    }
    await orbit();
    await lookAt(EYE_CAMERA.position, EYE_CAMERA.target);
    await shot("sample-eye");
    await readMetrics("sample/eye");
    for (const group of SAMPLE_PLANTS) {
      const plant = catalog.find((item) => item.id === group.plantId);
      const specimen = placed[group.plantId].specimens[0];
      const camera = elevatedCloseup(plant, specimen);
      await lookAt(camera.position, camera.target);
      await shot(`sample-close-${group.plantId}`);
      await readMetrics(`sample/close-${group.plantId}`);
    }
    const sampleFit = await enterPlanMode(page, { settleMs: 1200 });
    await page.locator(".plan-label").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => notes.push("sample plan: no .plan-label became visible"));
    await page.waitForTimeout(400);
    notes.push(`sample plan: zoom=${sampleFit.zoom} labels=${await page.locator(".plan-label").count()}`);
    await shot("sample-plan");
    await readMetrics("sample/plan");

    // —— 3. 汇总 ——
    const checks = budgetChecks({ orbit: views["default/orbit"], plan: views["default/plan"] });
    const sheet = buildContactSheet([
      [`${outDir}/before/01-orbit.png`, `${outDir}/before/02-plan.png`],
      [`${afterDir}/default-orbit.png`, `${afterDir}/default-plan.png`]
    ]);
    writeFileSync(`${outDir}/contact-sheet.png`, PNG.sync.write(sheet));
    const external = [...externalRequests];
    writeFileSync(`${outDir}/metrics.md`, metricsMarkdown({ views, checks, externalRequests: external, errors, notes }));
    writeFileSync(`${outDir}/metrics.json`, JSON.stringify({ views, checks, externalRequests: external, errors, notes }, null, 2));
    console.log(notes.join("\n"));
    for (const check of checks) console.log(`${check.ok ? "PASS" : "FAIL"} ${check.label}: ${check.value} (limit ${check.limit})`);
    console.log(external.length ? `FAIL offline: ${external.length} external request(s):\n${external.join("\n")}` : "PASS offline: no external requests");
    if (errors.length) console.log(`console errors/warnings (${errors.length}):\n${errors.slice(0, 20).join("\n")}`);
    const missing = ["sample-eye", "sample-plan", "default-orbit", "default-plan", ...SAMPLE_PLANTS.map((group) => `sample-close-${group.plantId}`)].filter((name) => !existsSync(`${afterDir}/${name}.png`));
    console.log(`model-fidelity-shots: ${basename(outDir)}/after + contact-sheet.png + metrics.md written`);
    const failed = checks.filter((check) => !check.ok);
    if (failed.length || external.length || missing.length) {
      console.error(`model-fidelity-shots: ${failed.length} budget failure(s), ${external.length} external request(s), ${missing.length} missing shot(s)${missing.length ? ` (${missing.join(", ")})` : ""}`);
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    if (!keepSample) await removeSampleDesign().catch((error) => console.error(`model-fidelity-shots: cleanup failed: ${error}`));
  }
}

const invokedDirectly = process.argv[1] && new URL(`file://${process.argv[1]}`).pathname === new URL(import.meta.url).pathname;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
