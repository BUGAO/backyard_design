// 物种画廊截图（阶段 2C 第 4 步：46 种配方逐一复审 + 预算核对）。
//
// 在运行中的工作台里（需要 go run ./cmd/server 与 npm run dev；建议 GARDEN_DB_PATH 指向 scratch 库）：
//   1. 默认设计：读环绕 / 平面两个机位的 gl.info（draw calls / 三角形）与 window.__garden.stats()
//      （实例 / 部件 / 贴图字节 / 着色器程序），对照预算（≤ 300 calls、≤ 400k 三角形、≤ 64 MiB 贴图、< 20 程序）；
//      画廊（46 种同场）三个机位另核 window.__garden.textureBudget()（活贴图数 / 字节，活贴图永不被淘汰所以如实）
//      对照 64 MiB 贴图预算与 draw call / 三角形上限，结果一并写进 metrics.json 与 metrics.md；
//   2. 经 API 新建一张 36×30 m 的画廊模板 + 一个设计：目录 46 种各一株，按目录顺序排成 8 列网格（列距 4.5 m、行距 5 m），
//      选色用目录 displayColor（面板里添加时的默认色）；
//   3. 每种一张特写：相机在株心正前方（+Z 侧）2.2 m、高 1.3 m，注视株高一半（高于 1.3 m 的植株按高度拉远 / 抬高相机，
//      让整株入画），画面左上角叠一枚「id · 中文名」标签 → dist/verify/species/<id>.png；
//   4. 画廊全景（环绕）与平面视角各一张，平面视角逐株采样足迹（株心 vs 同床 2.15 m 外的土面）；
//   5. 用 pngjs 把 46 张特写的中央 800×800 缩成 320×320 拼成 contact-sheet.png（6 列）。
// 只改内存中的相机；设计经 API 写入 scratch 库（重跑时先删除同名旧画廊，结束时也删除：工作台总是打开最新设计，
// 留着会让后续 verify:* 脚本打开画廊而不是默认设计；SPECIES_GALLERY_KEEP=1 保留）。
// 用法：npm run shots:species   （SHOTS_OUT=… 改输出目录；GARDEN_VERIFY_URL / GARDEN_API_URL 改地址）
// 退出码：默认设计任一硬预算超标时为 1（SPECIES_GALLERY_SOFT=1 只警告）。

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { chromium } from "playwright";
import { PNG } from "pngjs";

import { canvasBox, cameraProjector, colorDistance, enterPlanMode, hex, openWorkbench, parsePlants, readCamera, samplePatch } from "./lib/garden-verify.mjs";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";
const apiUrl = process.env.GARDEN_API_URL || new URL("api/", baseUrl).toString();
const outDir = process.env.SHOTS_OUT || "dist/verify/species";
const soft = process.env.SPECIES_GALLERY_SOFT === "1";
// 画廊设计默认在结束时删除（工作台总是打开最新设计，留着会让 verify:plan / probe:drag 等脚本打开 36×30 m 的画廊而不是默认设计）；
// SPECIES_GALLERY_KEEP=1 保留以便手工复查。
const keepGallery = process.env.SPECIES_GALLERY_KEEP === "1";

export const GALLERY_NAME = "物种画廊";
export const DEFAULT_DESIGN_NAME = "我的后院设计";
export const GRID = { cols: 8, colM: 4.5, rowM: 5 };
export const CLOSEUP = { distanceM: 2.2, eyeM: 1.3, fitHeightM: 1.8, minScale: 0.5 };
export const BUDGET = { calls: 300, callsTarget: 150, triangles: 400000, textureBytes: 64 * 1024 * 1024, programs: 20 };
// 联络表取每张特写画布中央 640×640（避开左右面板）缩成 320×320
const SHEET = { crop: 640, thumb: 320, cols: 6 };

// —— 纯函数（可单测）——

// 46 种按目录顺序排成网格：返回 { widthM, depthM, items: [{ ...plant, x, z }] }
export function galleryLayout(plants, grid = GRID) {
  const rows = Math.max(1, Math.ceil(plants.length / grid.cols));
  const widthM = grid.cols * grid.colM;
  const depthM = rows * grid.rowM;
  const items = plants.map((plant, index) => {
    const col = index % grid.cols;
    const row = Math.floor(index / grid.cols);
    return { ...plant, x: -widthM / 2 + grid.colM * (col + 0.5), z: -depthM / 2 + grid.rowM * (row + 0.5) };
  });
  return { widthM, depthM, rows, items };
}

export function galleryTemplate(layout) {
  return {
    name: GALLERY_NAME,
    description: "阶段 2C 物种复审：目录全部物种各一株，按目录顺序排成网格。",
    widthM: layout.widthM,
    depthM: layout.depthM,
    zones: [{ id: "gallery", name: "画廊", light: "full-sun", water: "medium", ph: "neutral", constraints: [] }],
    plantableAreas: [{ id: "gallery-bed", zoneId: "gallery", name: "画廊种植床", shape: "rectangle", x: 0, z: 0, width: layout.widthM - 0.8, depth: layout.depthM - 0.8 }],
    exclusionAreas: [],
    surfaces: [],
    terraces: [],
    structures: []
  };
}

export function galleryPlants(layout) {
  return layout.items.map((plant) => ({
    plantId: plant.id,
    zoneId: "gallery",
    x: plant.x,
    z: plant.z,
    count: 1,
    color: plant.displayColor || "#7fa8d6",
    enabled: true,
    specimens: [{ id: `${plant.id}-1`, x: plant.x, z: plant.z }]
  }));
}

// 特写机位：株心正前方（+Z）distance、高 eye，注视株高一半。基准 2.2 m / 1.3 m（fov 45 下约 1.8 m 入画）；
// 高于 fitHeightM 的植株按比例拉远、相机抬到株高 45%；矮小植株（地被 / 球根 / 垫状）按比例拉近（最少一半距离）、相机压低，
// 让每种都占画面同样的份量。
export function closeupCamera(plant, { x, z }, closeup = CLOSEUP) {
  const height = Math.max(Number(plant.matureHeightM) || 0.5, 0.15);
  const scale = Math.max(closeup.minScale, (height + 0.5) / closeup.fitHeightM);
  const distance = closeup.distanceM * scale;
  const eye = height > 1.7 ? height * 0.45 : Math.max(0.75, Math.min(closeup.eyeM, 0.6 + height * 0.5));
  return { position: [x, eye, z + distance], target: [x, height * 0.5, z], distance, height };
}

// 足迹采样点：株心与四个 0.3 m 偏移点（方尖碑 / 高杆株的正中是花架柱或茎，足迹色块在旁边）
export const FOOTPRINT_OFFSETS_M = [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]];

// 足迹对照点：同床上四株之间的土面（列距 / 行距各一半），最后一列 / 最后一行改朝内侧，避免采到床外的草坪。
export function footprintGapPoint(specimen, index, layout, grid = GRID) {
  const col = index % grid.cols;
  const row = Math.floor(index / grid.cols);
  const dx = grid.colM * 0.5 * (col < grid.cols - 1 ? 1 : -1);
  const dz = grid.rowM * 0.5 * (row < layout.rows - 1 ? 1 : -1);
  return { x: specimen.x + dx, z: specimen.z + dz };
}

// 预算核对：返回 [{ label, value, limit, ok }]。
// program 数只核环绕视角（风摆 / 法线弯曲材质的 program 预算）：gl.info.programs 是渲染器的累计缓存，
// 切到平面模式后同一批材质会因为无雾 / 无阴影再各编译一份，外加平面符号的 Line 材质，所以平面数 = 环绕数 + 平面独有份，只作记录。
// 贴图字节：有 textureBudget（活贴图统计）时按活贴图字节核，否则按缓存字节核。
export function budgetChecks(metrics, budget = BUDGET, { views = ["orbit", "plan"], prefix = "" } = {}) {
  const checks = [];
  for (const view of views) {
    const info = metrics[view];
    if (!info) continue;
    const label = `${prefix}${view}`;
    checks.push({ label: `${label} draw calls`, value: info.calls, limit: budget.calls, ok: info.calls <= budget.calls });
    checks.push({ label: `${label} triangles`, value: info.triangles, limit: budget.triangles, ok: info.triangles <= budget.triangles });
    if (info.plants) {
      const bytes = info.textureBudget?.liveBytes ?? info.plants.textures?.bytes ?? 0;
      checks.push({ label: `${label} texture bytes`, value: bytes, limit: budget.textureBytes, ok: bytes <= budget.textureBytes });
      if (view === "orbit") checks.push({ label: `${label} programs`, value: info.plants.programs, limit: budget.programs, ok: info.plants.programs < budget.programs });
    }
  }
  return checks;
}

function fmt(value) {
  return typeof value === "number" ? value.toLocaleString("en-US") : String(value ?? "—");
}

// metrics.md：默认设计 + 画廊各机位的指标与预算核对（画廊行按活贴图统计）
export function galleryMetricsMarkdown({ metrics, checks, footprints, externalRequests, errors, budget = BUDGET }) {
  const lines = ["# 物种画廊指标（阶段 2C）", "", `生成：${new Date().toISOString()}（scripts/species-gallery.mjs）`, ""];
  lines.push("## 机位指标", "", "| 设计 / 机位 | draw calls | 三角形 | programs(gl) | 实例 | 部件 | 缓存贴图数 / MiB | 活贴图数 / MiB |", "|---|---:|---:|---:|---:|---:|---:|---:|");
  for (const bucket of ["default", "gallery"]) {
    for (const [view, info] of Object.entries(metrics[bucket] || {})) {
      if (!info) continue;
      const plants = info.plants || {};
      const mib = (bytes) => (bytes != null ? (bytes / 1024 / 1024).toFixed(1) : "—");
      const live = info.textureBudget;
      lines.push(`| ${bucket}/${view} | ${fmt(info.calls)} | ${fmt(info.triangles)} | ${fmt(info.programs)} | ${fmt(plants.instances)} | ${fmt(plants.parts)} | ${fmt(plants.textures?.count)} / ${mib(plants.textures?.bytes)} | ${live ? `${fmt(live.liveCount)} / ${mib(live.liveBytes)}` : "—"} |`);
    }
  }
  lines.push("", "## 预算核对", "", `预算：draw calls ≤ ${budget.calls}（目标 ≤ ${budget.callsTarget}）、三角形 ≤ ${fmt(budget.triangles)}、贴图 ≤ ${budget.textureBytes / 1024 / 1024} MiB、程序 < ${budget.programs}（程序数只核环绕视角：gl.info.programs 是累计缓存，进平面模式后同一批材质再编译一份无雾 / 无阴影变体，外加平面符号的 Line 材质）。`, "");
  lines.push("| 检查 | 值 | 上限 | 结果 |", "|---|---:|---:|---|");
  for (const check of checks) lines.push(`| ${check.label} | ${fmt(check.value)} | ${fmt(check.limit)} | ${check.ok ? "PASS" : "FAIL"} |`);
  const hidden = (footprints || []).filter((item) => !item.visible);
  lines.push("", "## 平面足迹", "", `${(footprints || []).length - hidden.length}/${(footprints || []).length} 种在平面视角留下可见足迹${hidden.length ? `（缺：${hidden.map((item) => item.id).join("、")}）` : ""}。`);
  lines.push("", "## 离线断言", "", externalRequests?.length ? `FAIL：出现 ${externalRequests.length} 个外部请求。` : "PASS：没有 127.0.0.1 / localhost 以外的请求。");
  lines.push("", "## 控制台错误 / 警告", "", errors?.length ? errors.map((error) => `- ${error}`).join("\n") : "无。");
  return `${lines.join("\n")}\n`;
}

// 把 png 的 (sx, sy, size, size) 区域按 factor 盒式缩小后贴到 sheet 的 (dx, dy)
export function blitScaled(sheet, png, { sx, sy, size, factor, dx, dy }) {
  const out = Math.floor(size / factor);
  for (let y = 0; y < out; y += 1) {
    for (let x = 0; x < out; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let yy = 0; yy < factor; yy += 1) {
        for (let xx = 0; xx < factor; xx += 1) {
          const px = sx + x * factor + xx;
          const py = sy + y * factor + yy;
          if (px < 0 || py < 0 || px >= png.width || py >= png.height) continue;
          const idx = (png.width * py + px) << 2;
          r += png.data[idx];
          g += png.data[idx + 1];
          b += png.data[idx + 2];
          n += 1;
        }
      }
      const tx = dx + x;
      const ty = dy + y;
      if (tx < 0 || ty < 0 || tx >= sheet.width || ty >= sheet.height || n === 0) continue;
      const target = (sheet.width * ty + tx) << 2;
      sheet.data[target] = Math.round(r / n);
      sheet.data[target + 1] = Math.round(g / n);
      sheet.data[target + 2] = Math.round(b / n);
      sheet.data[target + 3] = 255;
    }
  }
}

export function buildContactSheet(files, { crop = SHEET.crop, thumb = SHEET.thumb, cols = SHEET.cols } = {}) {
  const factor = Math.max(1, Math.round(crop / thumb));
  const cell = Math.floor(crop / factor);
  const gap = 4;
  const rows = Math.max(1, Math.ceil(files.length / cols));
  const sheet = new PNG({ width: cols * (cell + gap) + gap, height: rows * (cell + gap) + gap });
  sheet.data.fill(24);
  for (let i = 3; i < sheet.data.length; i += 4) sheet.data[i] = 255;
  files.forEach((file, index) => {
    const png = PNG.sync.read(readFileSync(file));
    const sx = Math.max(0, Math.floor((png.width - crop) / 2));
    const sy = Math.max(0, Math.floor((png.height - crop) / 2));
    const col = index % cols;
    const row = Math.floor(index / cols);
    blitScaled(sheet, png, { sx, sy, size: Math.min(crop, png.width, png.height), factor, dx: gap + col * (cell + gap), dy: gap + row * (cell + gap) });
  });
  return sheet;
}

// —— 主流程 ——

async function api(path, options = {}) {
  const response = await fetch(new URL(path, apiUrl), { headers: { "content-type": "application/json" }, ...options });
  if (!response.ok) throw new Error(`${options.method || "GET"} ${path} → ${response.status} ${await response.text()}`);
  return response.json();
}

// 重跑：删除旧画廊设计与模板（在默认设计计量之前做，工作台打开时最新的就是默认设计、贴图缓存里没有画廊物种）
async function removeOldGallery() {
  for (const design of await api("designs")) {
    if (design.name === GALLERY_NAME) await api(`designs/${design.id}`, { method: "DELETE" });
  }
  for (const template of await api("templates")) {
    if (!template.builtin && template.name === GALLERY_NAME) await api(`templates/${template.id}`, { method: "DELETE" });
  }
}

async function createGallery(plants) {
  const layout = galleryLayout(plants);
  const template = await api("templates", { method: "POST", body: JSON.stringify(galleryTemplate(layout)) });
  const empty = await api("designs", { method: "POST", body: JSON.stringify({ name: GALLERY_NAME, templateId: template.id }) });
  const design = await api(`designs/${empty.id}`, {
    method: "PUT",
    body: JSON.stringify({ name: GALLERY_NAME, state: { ...empty.state, templateId: template.id, plants: galleryPlants(layout), customPlants: [] } })
  });
  return { layout, template, design };
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  const notes = [];
  const metrics = { default: {}, gallery: {} };
  const externalRequests = new Set();
  const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") errors.push(`${message.type()}: ${message.text()}`);
    });
    page.on("request", (request) => {
      const host = new URL(request.url()).hostname;
      if (host && host !== "127.0.0.1" && host !== "localhost") externalRequests.add(request.url());
    });
    const shot = (name, options = {}) => page.screenshot({ path: `${outDir}/${name}.png`, ...options });

    const readMetrics = async (bucket, label) => {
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
                  plants: window.__garden.stats?.() ?? null,
                  textureBudget: window.__garden.textureBudget?.() ?? null
                });
              });
            });
          })
      );
      metrics[bucket][label] = info;
      notes.push(`${bucket}/${label}: ${JSON.stringify(info)}`);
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
      await page.waitForTimeout(650);
    };

    const setLabel = (text, box) =>
      page.evaluate(
        ({ text, left, top }) => {
          let el = document.getElementById("gallery-label");
          if (!text) {
            el?.remove();
            return;
          }
          if (!el) {
            el = document.createElement("div");
            el.id = "gallery-label";
            document.body.appendChild(el);
          }
          el.textContent = text;
          el.style.cssText = `position:fixed;left:${left}px;top:${top}px;padding:6px 14px;background:rgba(18,26,16,.84);color:#fff;font:600 30px/1.2 -apple-system,system-ui,"PingFang SC",sans-serif;border-radius:8px;z-index:9999;pointer-events:none;white-space:nowrap`;
        },
        { text, left: box ? box.x + box.width / 2 - SHEET.crop / 2 + 12 : 12, top: box ? box.y + box.height / 2 - SHEET.crop / 2 + 12 : 12 }
      );

    const selectDesign = async (name) => {
      const select = page.locator('select[aria-label="选择设计"]');
      const options = await select.locator("option").allTextContents();
      if (!options.includes(name)) return false;
      const current = await select.evaluate((el) => el.options[el.selectedIndex]?.textContent || "");
      if (current !== name) {
        await select.selectOption({ label: name });
        await page.waitForTimeout(1500);
      }
      return true;
    };
    const readSignaturePlants = async () => parsePlants(await page.evaluate(() => document.querySelector(".scene-panel").dataset.sceneSignature));

    // —— 1. 默认设计预算 ——
    await removeOldGallery();
    await openWorkbench(page, baseUrl, { settleMs: 2500 });
    if (await selectDesign(DEFAULT_DESIGN_NAME)) {
      await page.getByRole("button", { name: "环绕视角" }).click();
      await page.waitForTimeout(900);
      await shot("default-orbit");
      await readMetrics("default", "orbit");
      await enterPlanMode(page, { settleMs: 900 });
      await shot("default-plan");
      await readMetrics("default", "plan");
      await page.getByRole("button", { name: "环绕视角" }).click();
      await page.waitForTimeout(600);
    } else {
      notes.push(`default design "${DEFAULT_DESIGN_NAME}" not found; budget metrics skipped`);
    }

    // —— 2. 画廊设计 ——
    const plants = await api("plants");
    const { layout, design } = await createGallery(plants);
    notes.push(`gallery design ${design.id}: ${layout.items.length} species on ${layout.widthM}×${layout.depthM} m`);
    await openWorkbench(page, baseUrl, { settleMs: 2500 });
    if (!(await selectDesign(GALLERY_NAME))) throw new Error("species-gallery: gallery design not listed after creation");
    await page.waitForTimeout(1200);
    const placed = await readSignaturePlants();
    const missing = layout.items.filter((plant) => !placed[plant.id]?.specimens?.length).map((plant) => plant.id);
    if (missing.length) throw new Error(`species-gallery: ${missing.length} species missing from the scene signature: ${missing.join(", ")}`);
    notes.push(`scene signature lists ${Object.keys(placed).length} plant groups`);

    // 全景
    await page.getByRole("button", { name: "环绕视角" }).click();
    await page.waitForTimeout(900);
    await lookAt([layout.widthM * 0.55, layout.depthM * 0.5, layout.depthM * 0.95], [0, 0.6, 0]);
    await shot("overview");
    await readMetrics("gallery", "overview");

    // 特写
    const box = await canvasBox(page);
    const files = [];
    for (const plant of layout.items) {
      const specimen = placed[plant.id].specimens[0];
      const camera = closeupCamera(plant, specimen);
      await lookAt(camera.position, camera.target);
      await setLabel(`${plant.id} · ${plant.commonName}`, box);
      await page.waitForTimeout(150);
      const file = `${outDir}/${plant.id}.png`;
      await shot(plant.id);
      files.push(file);
    }
    await setLabel("", box);
    await readMetrics("gallery", "closeup-last");

    // 平面视角 + 足迹采样
    const fit = await enterPlanMode(page, { settleMs: 1200 });
    // 平面标签总数有上限（46 组不一定全部出标签），出不出都不阻塞足迹采样
    await page
      .locator(".plan-label")
      .first()
      .waitFor({ state: "visible", timeout: 4000 })
      .catch(() => notes.push("plan: no .plan-label became visible (label cap), continuing"));
    await page.waitForTimeout(500);
    await shot("plan");
    await readMetrics("gallery", "plan");
    const plan = PNG.sync.read(readFileSync(`${outDir}/plan.png`));
    const project = cameraProjector(await readCamera(page), await canvasBox(page));
    // 足迹采样：株心（小株的足迹只有几个像素，取 3×3 中值）对比四株之间的床面土色；三通道差之和 > 45 算有足迹
    const footprints = layout.items.map((plant, index) => {
      const specimen = placed[plant.id].specimens[0];
      const gapPoint = footprintGapPoint(specimen, index, layout);
      const gap = project(gapPoint.x, gapPoint.z);
      const gapColor = samplePatch(plan, gap.x, gap.y);
      // 株心 + 四个 0.3 m 偏移点取差值最大的一个：方尖碑 / 高杆株的正中是花架柱或茎，足迹在旁边
      let best = { difference: -1, body: null };
      for (const [dx, dz] of FOOTPRINT_OFFSETS_M) {
        const body = project(specimen.x + dx, specimen.z + dz);
        const bodyColor = samplePatch(plan, body.x, body.y, 1);
        const difference = bodyColor.reduce((sum, channel, i) => sum + Math.abs(channel - gapColor[i]), 0);
        if (difference > best.difference) best = { difference, body: bodyColor };
      }
      return { id: plant.id, visible: best.difference > 45, body: hex(best.body), gap: hex(gapColor) };
    });
    const hidden = footprints.filter((item) => !item.visible);
    notes.push(`plan: zoom=${fit.zoom} footprints visible ${footprints.length - hidden.length}/${footprints.length}${hidden.length ? ` (missing: ${hidden.map((item) => `${item.id} ${item.body}~${item.gap}`).join(", ")})` : ""}`);

    // 联络表
    const sheet = buildContactSheet(files);
    writeFileSync(`${outDir}/contact-sheet.png`, PNG.sync.write(sheet));

    // 汇总：默认设计 + 画廊三机位（46 种同场的贴图字节按活贴图核对 64 MiB）
    const checks = [
      ...budgetChecks(metrics.default),
      ...budgetChecks(metrics.gallery, BUDGET, { views: ["overview", "closeup-last", "plan"], prefix: "gallery " })
    ];
    metrics.budget = checks;
    metrics.footprints = footprints;
    metrics.externalRequests = [...externalRequests];
    metrics.errors = errors;
    writeFileSync(`${outDir}/metrics.json`, JSON.stringify(metrics, null, 2));
    writeFileSync(`${outDir}/metrics.md`, galleryMetricsMarkdown({ metrics, checks, footprints, externalRequests: [...externalRequests], errors }));
    console.log(notes.join("\n"));
    for (const check of checks) console.log(`${check.ok ? "PASS" : "FAIL"} ${check.label}: ${check.value} (limit ${check.limit})`);
    if (externalRequests.size) console.log(`external requests (${externalRequests.size}):\n${[...externalRequests].slice(0, 10).join("\n")}`);
    if (errors.length) console.log(`console errors/warnings (${errors.length}):\n${errors.slice(0, 20).join("\n")}`);
    console.log(`species-gallery: ${files.length} close-ups + contact sheet written to ${outDir}`);
    const failed = checks.filter((check) => !check.ok);
    if (failed.length && !soft) {
      console.error(`species-gallery: ${failed.length} budget check(s) failed`);
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    if (!keepGallery) await removeOldGallery().catch((error) => console.error(`species-gallery: cleanup failed: ${error}`));
  }
}

const invokedDirectly = process.argv[1] && new URL(`file://${process.argv[1]}`).pathname === new URL(import.meta.url).pathname;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
