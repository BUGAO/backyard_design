// 花叶贴图生成 / 抠图脚本（阶段 3，"AI 花叶贴图没有 API key"的替代路径）。
//
// 产物：src/assets/plants/textures/<painterKey>[.tint].png（512² RGBA、透明背景），foliage.js 在构建期收集并替换
// 对应画笔的程序化贴图（见该目录 README.md）。三条来源，按有没有 key 选：
//   --provider pollinations   无 key、免费（https://image.pollinations.ai，Flux）；返回白底 JPEG，本脚本做白底抠图与去角标
//   --provider openai         需要环境变量 OPENAI_API_KEY（gpt-image-1，直接要透明背景 PNG，不用抠图）
//   --provider gemini         需要环境变量 GEMINI_API_KEY（gemini-2.5-flash-image，白底 PNG，本脚本抠图）
//   --from <图片>             不联网：把任意白底图片（网页版 AI 生成、CC0 照片、手绘扫描）抠成透明 PNG
// 本脚本从不读取 / 写入 key 文件，只从环境变量取；没有对应变量时给出提示并以 2 退出。
//
// 用法：
//   node scripts/gen-plant-textures.mjs <painterKey...> [--provider pollinations] [--seed 7] [--size 512]
//        [--tint] [--prompt "…"] [--out src/assets/plants/textures] [--dry-run] [--keep-raw]
//   node scripts/gen-plant-textures.mjs --list                      列出画笔键与默认提示词
//   node scripts/gen-plant-textures.mjs peony-bomb --from ~/Downloads/peony.png [--tint]
// 抠图：背景参考色取图片边框像素的中位数（生成图的"白底"常是 200–235 的暖灰），从四边洪泛填充
// "与参考色接近且低饱和"的像素得到背景蒙版（白色花瓣在内部、不与边界相连，不会被抠掉），蒙版边缘按
// 离参考色的距离羽化；Pollinations 的右下角标先裁掉（裁去右 / 下各 12% 再缩放回目标尺寸）。
// 提示词避开画笔键里的行话（"mophead" 会生成蘑菇头发型），主体描述见 SUBJECTS。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_OUT_DIR = join(ROOT, "src/assets/plants/textures");
export const PROVIDERS = ["pollinations", "openai", "gemini"];
export const KEY_ENV = { openai: "OPENAI_API_KEY", gemini: "GEMINI_API_KEY" };

// 每个画笔键的主体描述（英文，生成模型对英文更稳）。花：单朵 / 一小簇正面；叶：一小丛带枝的叶片。
export const SUBJECTS = {
  // shrubs
  "broad-serrate": "a small spray of broad serrated hydrangea leaves on a short stem",
  mophead: "one round hydrangea flower head made of many small four-petal florets, front view",
  "pinnate-glossy": "a sprig of glossy pinnate rose leaves",
  "tiny-glossy": "a dense sprig of tiny glossy boxwood leaves",
  "glossy-ovate": "a sprig of dark glossy ovate camellia leaves",
  "small-ovate": "a sprig of small ovate azalea leaves",
  heart: "a sprig of heart-shaped lilac leaves",
  ovate: "a sprig of medium green ovate leaves on a twig",
  "pinnate-red": "a sprig of red-tinged pinnate nandina leaves",
  "rose-layered": "one fully open layered garden rose flower, front view",
  "funnel-mass": "a cluster of funnel-shaped azalea flowers, front view",
  panicle: "one upright conical lilac flower panicle",
  "tubular-cluster": "a cluster of small tubular weigela flowers with leaves",
  "corymb-flat": "one flat-topped spiraea flower corymb, top view",
  "berry-cluster": "a cluster of small round red nandina berries",
  // trees / climbers / groundcover
  palmate: "a spray of palmate Japanese maple leaves on a thin twig",
  "canopy-top": "a round dense tree canopy seen from directly above",
  "sparse-ovate": "a few large ovate magnolia leaves on a twig",
  tiny: "a dense sprig of tiny rounded leaves",
  "axillary-dots": "a twig with clusters of tiny golden osmanthus flowers at the leaf axils",
  "cup-large": "one large cup-shaped magnolia flower, front view",
  "star-flat": "one flat star-shaped clematis flower, front view",
  "tubular-pair": "a pair of tubular honeysuckle flowers with leaves",
  "button-mass": "a dense mass of tiny button-like flowers, front view",
  // perennials
  "linear-grey": "a small tuft of narrow grey-green lavender leaves",
  "spike-lavender": "one lavender flower spike, upright",
  "lobed-peony": "a sprig of deeply lobed peony leaves",
  "peony-bomb": "one fully double bomb-type peony flower, front view",
  spike: "one upright flower spike with small florets",
  sword: "a fan of upright sword-shaped iris leaves",
  "iris-flower": "one bearded iris flower, front view",
  strap: "a fan of arching strap-shaped daylily leaves",
  trumpet: "one trumpet-shaped daylily flower, front view",
  "broad-ribbed": "a clump of broad ribbed hosta leaves",
  pinnate: "a sprig of soft pinnate fern-like leaves",
  plume: "one feathery astilbe flower plume, upright",
  "lobed-round": "a small clump of round lobed heuchera leaves",
  lobed: "a sprig of lobed geranium leaves",
  "fleshy-round": "a rosette of fleshy round sedum leaves",
  "umbel-flat": "one flat-topped sedum flower umbel, top view",
  linear: "a tuft of narrow linear leaves",
  button: "a few small button flowers on thin stems",
  "cone-daisy": "one coneflower daisy with a raised centre, front view",
  "panicle-dome": "one dome-shaped flower panicle of small florets",
  lanceolate: "a sprig of lanceolate leaves on a stem",
  frond: "one arching fern frond",
  // grasses / bulbs
  blade: "a small tuft of arching grass blades",
  "fine-blade": "a small tuft of very fine grass blades",
  "bottlebrush-plume": "one bottlebrush grass plume, upright",
  "silver-plume": "one silvery feathery miscanthus plume, upright",
  "cup-tulip": "one cup-shaped tulip flower, side view",
  "narcissus-corona": "one narcissus flower with a trumpet corona, front view",
  "allium-sphere": "one spherical allium flower head, front view",
  "trumpet-recurved": "one lily flower with recurved petals, front view"
};

export const STYLE_SUFFIX =
  "botanical illustration, stylized but detailed, soft painterly shading, centered, isolated on a pure white background, no shadow, no text, no watermark";

export function promptFor(painterKey, override) {
  if (override) return override;
  const subject = SUBJECTS[painterKey] || `a small cluster of garden plant ${painterKey.replace(/-/g, " ")}`;
  return `${subject}, ${STYLE_SUFFIX}`;
}

export function outputName(painterKey, tint) {
  return `${painterKey}${tint ? ".tint" : ""}.png`;
}

// —— 参数 ——
export function parseArgs(argv) {
  const options = { keys: [], provider: "pollinations", seed: 7, size: 512, tint: false, prompt: null, out: DEFAULT_OUT_DIR, dryRun: false, keepRaw: false, from: null, list: false, help: false, tolerance: 40 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length) throw new Error(`${arg} 需要一个值`);
      return argv[index];
    };
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--list") options.list = true;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--keep-raw") options.keepRaw = true;
    else if (arg === "--tint") options.tint = true;
    else if (arg === "--provider") options.provider = next();
    else if (arg === "--seed") options.seed = Number(next());
    else if (arg === "--size") options.size = Number(next());
    else if (arg === "--tolerance") options.tolerance = Number(next());
    else if (arg === "--prompt") options.prompt = next();
    else if (arg === "--out") options.out = resolve(next());
    else if (arg === "--from") options.from = resolve(next());
    else if (arg.startsWith("--")) throw new Error(`未知选项 ${arg}`);
    else options.keys.push(arg);
  }
  if (!PROVIDERS.includes(options.provider)) throw new Error(`--provider 只接受 ${PROVIDERS.join(" / ")}`);
  if (!(Number.isInteger(options.size) && options.size >= 64 && options.size <= 2048)) throw new Error("--size 必须是 64–2048 的整数");
  if (options.from && options.keys.length !== 1) throw new Error("--from 一次只处理一个画笔键");
  if (!(Number.isFinite(options.tolerance) && options.tolerance >= 5 && options.tolerance <= 120)) throw new Error("--tolerance 必须在 5–120 之间");
  return options;
}

// —— 抠图（纯函数，RGBA 像素数组）——

// 边框像素的中位色 = 背景参考色（生成图的"白底"常是 200–235 的暖灰，不能按纯白判定）
export function borderReference(data, width, height, inset = 1) {
  const channels = [[], [], []];
  const take = (x, y) => {
    const offset = (y * width + x) * 4;
    for (let c = 0; c < 3; c += 1) channels[c].push(data[offset + c]);
  };
  for (let x = 0; x < width; x += 1) {
    take(x, inset);
    take(x, height - 1 - inset);
  }
  for (let y = 0; y < height; y += 1) {
    take(inset, y);
    take(width - 1 - inset, y);
  }
  return channels.map((values) => {
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] ?? 255;
  });
}

// 背景判定：与参考色的欧氏距离 ≤ tolerance 且低饱和（max−min ≤ 32）且够亮（min ≥ 150）——浅粉 / 浅黄花瓣饱和度更高，不会被当背景
export function isBackgroundLike(r, g, b, reference, tolerance = 40) {
  const distance = Math.hypot(r - reference[0], g - reference[1], b - reference[2]);
  return distance <= tolerance && Math.max(r, g, b) - Math.min(r, g, b) <= 32 && Math.min(r, g, b) >= 150;
}

// 兼容旧调用：纯白判定（阈值 232）
export function isNearWhite(r, g, b, threshold = 232) {
  return isBackgroundLike(r, g, b, [255, 255, 255], (255 - threshold) * Math.sqrt(3));
}

// 从四边洪泛填充"背景色"像素 → 背景蒙版（Uint8Array，1 = 背景）
export function backgroundMask(data, width, height, { tolerance = 40, reference = borderReference(data, width, height) } = {}) {
  const mask = new Uint8Array(width * height);
  const stack = [];
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const index = y * width + x;
    if (mask[index]) return;
    const offset = index * 4;
    if (!isBackgroundLike(data[offset], data[offset + 1], data[offset + 2], reference, tolerance)) return;
    mask[index] = 1;
    stack.push(index);
  };
  for (let x = 0; x < width; x += 1) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    push(0, y);
    push(width - 1, y);
  }
  while (stack.length) {
    const index = stack.pop();
    const x = index % width;
    const y = (index - x) / width;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }
  return mask;
}

// 应用蒙版：背景 alpha 0；紧邻背景的前景像素按离参考色的距离羽化（避免硬边白圈）；返回新的 RGBA 数组
export function keyOutBackground(data, width, height, options = {}) {
  const reference = options.reference || borderReference(data, width, height);
  const tolerance = options.tolerance ?? 40;
  const mask = backgroundMask(data, width, height, { tolerance, reference });
  const out = new Uint8ClampedArray(data.length);
  out.set(data);
  const neighbourIsBackground = (x, y) => {
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (mask[ny * width + nx]) return true;
      }
    }
    return false;
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const offset = index * 4;
      if (mask[index]) {
        out[offset + 3] = 0;
        continue;
      }
      if (neighbourIsBackground(x, y)) {
        // 边缘像素：越接近背景色越透明（抗锯齿混进来的背景），下限 0.35 保住轮廓
        const distance = Math.hypot(out[offset] - reference[0], out[offset + 1] - reference[1], out[offset + 2] - reference[2]);
        const alpha = Math.min(1, Math.max(0.35, (distance - tolerance) / tolerance));
        out[offset + 3] = Math.round(255 * alpha);
      }
    }
  }
  return { data: out, mask, reference };
}

// 蒙版统计：背景占比（用于判断生成图是否真的是白底）
export function backgroundRatio(mask) {
  let count = 0;
  for (let index = 0; index < mask.length; index += 1) count += mask[index];
  return mask.length ? count / mask.length : 0;
}

// —— 供应商 ——
export function pollinationsUrl(prompt, { seed = 7, size = 512 } = {}) {
  const params = new URLSearchParams({ width: String(size), height: String(size), seed: String(seed), nologo: "true", model: "flux" });
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?${params.toString()}`;
}

async function fetchBytes(url, init) {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${url.slice(0, 80)}… → HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function generateWithPollinations(prompt, options) {
  // 多要一圈：右下角标裁掉后再缩回目标尺寸
  const bytes = await fetchBytes(pollinationsUrl(prompt, { seed: options.seed, size: options.size }));
  return { bytes, cropWatermark: true, hasAlpha: false };
}

async function generateWithOpenAI(prompt, options) {
  const key = process.env[KEY_ENV.openai];
  if (!key) throw Object.assign(new Error(`缺少环境变量 ${KEY_ENV.openai}（请自行 export，本脚本不读取任何 key 文件）`), { exitCode: 2 });
  const response = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: "gpt-image-1", prompt: prompt.replace("isolated on a pure white background", "transparent background"), size: "1024x1024", background: "transparent", output_format: "png", n: 1 })
  });
  if (!response.ok) throw new Error(`OpenAI → HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
  const body = await response.json();
  const b64 = body?.data?.[0]?.b64_json;
  if (!b64) throw new Error("OpenAI 响应里没有 b64_json");
  return { bytes: Buffer.from(b64, "base64"), cropWatermark: false, hasAlpha: true };
}

async function generateWithGemini(prompt, options) {
  const key = process.env[KEY_ENV.gemini];
  if (!key) throw Object.assign(new Error(`缺少环境变量 ${KEY_ENV.gemini}（请自行 export，本脚本不读取任何 key 文件）`), { exitCode: 2 });
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["IMAGE"] } })
  });
  if (!response.ok) throw new Error(`Gemini → HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
  const body = await response.json();
  const part = body?.candidates?.[0]?.content?.parts?.find((candidate) => candidate.inlineData?.data);
  if (!part) throw new Error("Gemini 响应里没有图片");
  return { bytes: Buffer.from(part.inlineData.data, "base64"), cropWatermark: false, hasAlpha: false };
}

const GENERATORS = { pollinations: generateWithPollinations, openai: generateWithOpenAI, gemini: generateWithGemini };

// —— 图像处理（sharp 只在这里用；缺失时给出安装提示）——
async function loadSharp() {
  try {
    return (await import("sharp")).default;
  } catch {
    throw Object.assign(new Error("缺少 sharp：npm i -D sharp（本脚本不会自动安装）"), { exitCode: 2 });
  }
}

export async function toTransparentPng(bytes, { size = 512, cropWatermark = false, hasAlpha = false, tolerance = 40 } = {}) {
  const sharp = await loadSharp();
  let image = sharp(bytes);
  if (cropWatermark) {
    const meta = await image.metadata();
    const width = meta.width || size;
    const height = meta.height || size;
    image = image.extract({ left: 0, top: 0, width: Math.round(width * 0.88), height: Math.round(height * 0.88) });
  }
  const { data, info } = await image.resize(size, size, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: hasAlpha ? 0 : 1 } }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let rgba = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
  let ratio = null;
  if (!hasAlpha) {
    const keyed = keyOutBackground(rgba, info.width, info.height, { tolerance });
    rgba = keyed.data;
    ratio = backgroundRatio(keyed.mask);
  }
  const png = await sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  return { png, backgroundRatio: ratio };
}

// —— 主流程 ——
export async function generateTexture(painterKey, options) {
  const prompt = promptFor(painterKey, options.prompt);
  const target = join(options.out, outputName(painterKey, options.tint));
  if (options.dryRun) return { painterKey, prompt, target, dryRun: true };
  let source;
  if (options.from) {
    // 本地图片一律按白底抠图（即使是带 alpha 的 PNG，白色区域也视为背景）
    source = { bytes: readFileSync(options.from), cropWatermark: false, hasAlpha: false };
  } else {
    source = await GENERATORS[options.provider](prompt, options);
  }
  if (options.keepRaw) {
    mkdirSync(options.out, { recursive: true });
    writeFileSync(join(options.out, `${painterKey}.raw${source.hasAlpha ? ".png" : ".jpg"}`), source.bytes);
  }
  const { png, backgroundRatio: ratio } = await toTransparentPng(source.bytes, { size: options.size, cropWatermark: source.cropWatermark, hasAlpha: source.hasAlpha, tolerance: options.tolerance });
  if (ratio !== null && ratio < 0.2) {
    throw new Error(`${painterKey}: 生成图几乎没有白色背景（背景占比 ${(ratio * 100).toFixed(0)}%），抠图不可靠——换个 seed 或 prompt 再试`);
  }
  mkdirSync(options.out, { recursive: true });
  writeFileSync(target, png);
  return { painterKey, prompt, target, backgroundRatio: ratio, bytes: png.length };
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  if (options.help) {
    console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").filter((line) => line.startsWith("//")).slice(0, 18).map((line) => line.replace(/^\/\/ ?/, "")).join("\n"));
    return;
  }
  if (options.list) {
    for (const key of Object.keys(SUBJECTS)) console.log(`${key.padEnd(20)} ${promptFor(key)}`);
    return;
  }
  if (options.keys.length === 0) {
    console.error("请给出至少一个画笔键（--list 查看），或 --help");
    process.exit(1);
  }
  const failures = [];
  for (const key of options.keys) {
    try {
      const result = await generateTexture(key, options);
      if (result.dryRun) console.log(`[dry-run] ${key} → ${result.target}\n  prompt: ${result.prompt}`);
      else console.log(`${key} → ${result.target}（${(result.bytes / 1024).toFixed(0)} KB${result.backgroundRatio !== null ? `，背景 ${(result.backgroundRatio * 100).toFixed(0)}%` : ""}）`);
    } catch (error) {
      failures.push(key);
      console.error(`${key}: ${error.message}`);
      if (error.exitCode === 2) process.exit(2);
    }
  }
  if (failures.length) process.exit(1);
  if (!options.dryRun) console.log(`完成。重新加载页面后生效（构建期收集：dev 服务器会自动重载；生产构建需重新 npm run build）。`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(error.exitCode || 1);
  });
}
