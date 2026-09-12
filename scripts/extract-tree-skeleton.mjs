// 乔木骨架提取（阶段 3：真实树干 / 分枝 + 叶位点，叶卡 / 花卡仍由本项目的画笔画）
//
// 把 CC0 扫描乔木（Poly Haven 的多文件 glTF）变成一份 ≤ 3 MB 的 src/assets/plants/models/<skeletonId>.glb：
//   1. 按材质名找到树干 / 分枝 / 叶 primitive；
//   2. 树干与分枝：把材质的 KHR_texture_transform 烘进 UV → weld → meshopt simplify 到目标三角数 →
//      diffuse × AO 烘成一张 ≤ --texture 像素的 JPEG 底色（去掉法线 / 金属粗糙 / AO 贴图，roughness 0.95 metallic 0）；
//   3. 叶：190 万三角的叶片几何不进包——按索引做并查集连通分量（顶点不共享时先按位置焊接），每个分量 → 质心 /
//      面积加权法线（朝外）/ 尺寸 sqrt(面积)，再按 8×8×8 体素分层抽样到 --sites 个，作为 leaf_sites（POINTS，
//      属性 POSITION / NORMAL / _SIZE）挂在根节点下；three 的 GLTFLoader 会把它读成 THREE.Points，_SIZE → attributes._size；
//   4. 归一化：树干基部中心到原点、底面 y=0、整树高 1 m；根节点 extras 记 { realHeightM, realSpreadM, sites, trunkTriangles, branchTriangles, trunkBase }；
//   5. dedup → prune → reorder → quantize（POSITION / NORMAL / TEXCOORD）→ EXT_meshopt_compression 写出，打印 manifest 片段。
// 原始 .gltf 引用的其它贴图（法线 / arm / 叶贴图）不需要下载：读入前先把所有 image / texture 引用从 JSON 里剥掉，
// 只把 .bin 喂给 NodeIO.readJSON；底色贴图由本脚本按材质里登记的 uri 自己用 sharp 读。
//
// 用法：
//   node scripts/extract-tree-skeleton.mjs <skeletonId> <input.gltf> --trunk-material <name> --branch-material <name> --leaf-material <name>
//        [--trunk-tris 6000] [--branch-tris 14000] [--sites 3000] [--texture 512] [--trunk-ao <jpg>] [--branch-ao <jpg>]
//        [--gain 1.0] [--source url] [--author name] [--license CC0-1.0] [--out path] [--dry-run]
// 退出码：0 成功；1 用法 / 输入错误；3 产物超过 3 MB。
// 纯函数（并查集分量、分量统计、法线定向、分层抽样、归一化、UV 变换）都导出给 extract-tree-skeleton.test.js。

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const MODELS_DIR = join(ROOT, "src/assets/plants/models");
export const MAX_FILE_BYTES = 3 * 1024 * 1024;
export const SITE_ATTRIBUTE = "_SIZE";

const USAGE = `用法：node scripts/extract-tree-skeleton.mjs <skeletonId> <input.gltf> --trunk-material <name> --branch-material <name> --leaf-material <name>
       [--trunk-tris 6000] [--branch-tris 14000] [--sites 3000] [--texture 512] [--trunk-ao jpg] [--branch-ao jpg] [--gain 1]
       [--source url] [--author name] [--license CC0-1.0] [--out path] [--dry-run]`;

// —— 参数 ——
export function parseArgs(argv) {
  const options = {
    id: null,
    input: null,
    trunkMaterial: null,
    branchMaterial: null,
    leafMaterial: null,
    trunkTris: 6000,
    branchTris: 14000,
    sites: 3000,
    texture: 512,
    trunkAo: null,
    branchAo: null,
    gain: 1,
    source: "",
    author: "",
    license: "CC0-1.0",
    out: null,
    dryRun: false,
    help: false
  };
  const positional = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length) throw new Error(`${arg} 需要一个值`);
      return argv[index];
    };
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--trunk-material") options.trunkMaterial = next();
    else if (arg === "--branch-material") options.branchMaterial = next();
    else if (arg === "--leaf-material") options.leafMaterial = next();
    else if (arg === "--trunk-tris") options.trunkTris = Number(next());
    else if (arg === "--branch-tris") options.branchTris = Number(next());
    else if (arg === "--sites") options.sites = Number(next());
    else if (arg === "--texture") options.texture = Number(next());
    else if (arg === "--trunk-ao") options.trunkAo = next();
    else if (arg === "--branch-ao") options.branchAo = next();
    else if (arg === "--gain") options.gain = Number(next());
    else if (arg === "--source") options.source = next();
    else if (arg === "--author") options.author = next();
    else if (arg === "--license") options.license = next();
    else if (arg === "--out") options.out = next();
    else if (arg.startsWith("--")) throw new Error(`未知选项 ${arg}`);
    else positional.push(arg);
  }
  [options.id = null, options.input = null] = positional;
  if (!options.help) {
    if (!options.id || !/^[a-z][a-z0-9-]*$/.test(options.id)) throw new Error("skeletonId 必须是小写字母 / 数字 / 连字符");
    if (!options.input) throw new Error("缺少输入 .gltf");
    for (const key of ["trunkMaterial", "branchMaterial", "leafMaterial"]) if (!options[key]) throw new Error(`缺少 --${key.replace("Material", "-material")}`);
    for (const key of ["trunkTris", "branchTris", "sites"]) if (!(Number.isInteger(options[key]) && options[key] > 0)) throw new Error(`--${key} 必须是正整数`);
    if (!(options.texture >= 64 && options.texture <= 2048)) throw new Error("--texture 必须在 64–2048");
    if (!(options.gain > 0)) throw new Error("--gain 必须为正");
  }
  return options;
}

// —— 并查集连通分量 ——
// indices（三角形索引）→ 每个顶点的分量编号（0..n-1 压缩过；没被任何三角引用的顶点标 -1，不计入 count）；
// 返回 { labels: Int32Array, count }
export function connectedComponents(indices, vertexCount) {
  const parent = new Int32Array(vertexCount);
  const used = new Uint8Array(vertexCount);
  for (let index = 0; index < vertexCount; index += 1) parent[index] = index;
  for (let index = 0; index < indices.length; index += 1) used[indices[index]] = 1;
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra < rb ? rb : ra] = ra < rb ? ra : rb;
  };
  for (let index = 0; index + 2 < indices.length; index += 3) {
    union(indices[index], indices[index + 1]);
    union(indices[index + 1], indices[index + 2]);
  }
  const labels = new Int32Array(vertexCount);
  const compact = new Map();
  for (let index = 0; index < vertexCount; index += 1) {
    if (!used[index]) {
      labels[index] = -1;
      continue;
    }
    const root = find(index);
    let label = compact.get(root);
    if (label === undefined) {
      label = compact.size;
      compact.set(root, label);
    }
    labels[index] = label;
  }
  return { labels, count: compact.size };
}

// 按位置焊接（量化到 eps 网格）：返回把每个顶点映射到代表顶点的 Int32Array
export function weldByPosition(positions, eps = 1e-4) {
  const count = positions.length / 3;
  const remap = new Int32Array(count);
  const seen = new Map();
  for (let index = 0; index < count; index += 1) {
    const key = `${Math.round(positions[index * 3] / eps)},${Math.round(positions[index * 3 + 1] / eps)},${Math.round(positions[index * 3 + 2] / eps)}`;
    const existing = seen.get(key);
    if (existing === undefined) {
      seen.set(key, index);
      remap[index] = index;
    } else remap[index] = existing;
  }
  return remap;
}

// 每个分量的质心 / 面积加权法线 / 面积 / 三角数（法线尚未定向）
// labels 按顶点给分量号；triangleLabels（可选）按三角给分量号（体素簇：同一顶点可属于多个簇）
export function componentStats(positions, indices, labels, count, triangleLabels = null) {
  const centroid = new Float64Array(count * 3);
  const normal = new Float64Array(count * 3);
  const area = new Float64Array(count);
  const tris = new Int32Array(count);
  for (let index = 0; index + 2 < indices.length; index += 3) {
    const a = indices[index];
    const b = indices[index + 1];
    const c = indices[index + 2];
    const label = triangleLabels ? triangleLabels[index / 3] : labels[a];
    const ax = positions[a * 3];
    const ay = positions[a * 3 + 1];
    const az = positions[a * 3 + 2];
    const ux = positions[b * 3] - ax;
    const uy = positions[b * 3 + 1] - ay;
    const uz = positions[b * 3 + 2] - az;
    const vx = positions[c * 3] - ax;
    const vy = positions[c * 3 + 1] - ay;
    const vz = positions[c * 3 + 2] - az;
    // 叉积 = 2 × 面积 × 法线
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const twice = Math.hypot(nx, ny, nz);
    const triArea = twice / 2;
    // 法线累加时统一半球（同一片叶的两面 / 翻转三角不互相抵消）：以第一条累加的方向为准
    const sign = normal[label * 3] * nx + normal[label * 3 + 1] * ny + normal[label * 3 + 2] * nz < 0 ? -1 : 1;
    normal[label * 3] += nx * sign;
    normal[label * 3 + 1] += ny * sign;
    normal[label * 3 + 2] += nz * sign;
    const cx = (ax + positions[b * 3] + positions[c * 3]) / 3;
    const cy = (ay + positions[b * 3 + 1] + positions[c * 3 + 1]) / 3;
    const cz = (az + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3;
    centroid[label * 3] += cx * triArea;
    centroid[label * 3 + 1] += cy * triArea;
    centroid[label * 3 + 2] += cz * triArea;
    area[label] += triArea;
    tris[label] += 1;
  }
  const out = [];
  for (let label = 0; label < count; label += 1) {
    if (tris[label] === 0 || area[label] <= 0) continue;
    const len = Math.hypot(normal[label * 3], normal[label * 3 + 1], normal[label * 3 + 2]) || 1;
    out.push({
      position: [centroid[label * 3] / area[label], centroid[label * 3 + 1] / area[label], centroid[label * 3 + 2] / area[label]],
      normal: [normal[label * 3] / len, normal[label * 3 + 1] / len, normal[label * 3 + 2] / len],
      area: area[label],
      size: Math.sqrt(area[label]),
      tris: tris[label]
    });
  }
  return out;
}

// 分量太少（叶片连成一大团）时按体素把三角形切成小簇：cell 是体素边长（米）；返回按三角编号的簇标签
export function voxelClusters(positions, indices, cell) {
  const triCount = Math.floor(indices.length / 3);
  const triangleLabels = new Int32Array(triCount);
  const buckets = new Map();
  for (let t = 0; t < triCount; t += 1) {
    const a = indices[t * 3];
    const b = indices[t * 3 + 1];
    const c = indices[t * 3 + 2];
    const cx = (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3;
    const cy = (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1]) / 3;
    const cz = (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3;
    const key = `${Math.floor(cx / cell)},${Math.floor(cy / cell)},${Math.floor(cz / cell)}`;
    let label = buckets.get(key);
    if (label === undefined) {
      label = buckets.size;
      buckets.set(key, label);
    }
    triangleLabels[t] = label;
  }
  return { triangleLabels, count: buckets.size };
}

// 法线朝外：参考点取树轴（axisX, axisZ 的竖线）上高度为 min(叶高, 冠心高) 的点——冠心以上的叶参考点在其下方
// （法线略朝上），冠心以下的叶参考点与其等高（法线朝外而不朝下）；与"质心 − 参考点"点积为负则翻转
export function orientOutward(site, { axisX = 0, axisZ = 0, canopyCenterY = 0 } = {}) {
  const refY = Math.min(site.position[1], canopyCenterY);
  const dx = site.position[0] - axisX;
  const dy = site.position[1] - refY;
  const dz = site.position[2] - axisZ;
  const dot = site.normal[0] * dx + site.normal[1] * dy + site.normal[2] * dz;
  if (dot < 0) return { ...site, normal: [-site.normal[0] || 0, -site.normal[1] || 0, -site.normal[2] || 0] };
  return site;
}

export function boundsOf(points) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const point of points) {
    const p = point.position || point;
    for (let axis = 0; axis < 3; axis += 1) {
      if (p[axis] < min[axis]) min[axis] = p[axis];
      if (p[axis] > max[axis]) max[axis] = p[axis];
    }
  }
  return { min, max };
}

// 分层抽样：把 sites 按 grid³ 体素分桶，桶内按"到冠心的距离"降序（外壳优先），各桶轮流取一个直到凑够 count
export function stratifiedSample(sites, count, { grid = 8, bounds = boundsOf(sites), center = null } = {}) {
  if (sites.length <= count) return sites.slice();
  const size = [0, 1, 2].map((axis) => Math.max(bounds.max[axis] - bounds.min[axis], 1e-9));
  const mid = center || [0, 1, 2].map((axis) => (bounds.min[axis] + bounds.max[axis]) / 2);
  const buckets = new Map();
  for (const site of sites) {
    const cell = [0, 1, 2].map((axis) => Math.min(grid - 1, Math.floor(((site.position[axis] - bounds.min[axis]) / size[axis]) * grid)));
    const key = cell[0] + cell[1] * grid + cell[2] * grid * grid;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = [];
      buckets.set(key, bucket);
    }
    bucket.push(site);
  }
  const ordered = [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([, bucket]) => {
    const radial = (site) => Math.hypot(site.position[0] - mid[0], site.position[1] - mid[1], site.position[2] - mid[2]);
    return bucket.sort((a, b) => radial(b) - radial(a));
  });
  const out = [];
  let round = 0;
  while (out.length < count) {
    let took = false;
    for (const bucket of ordered) {
      if (round < bucket.length) {
        out.push(bucket[round]);
        took = true;
        if (out.length >= count) break;
      }
    }
    if (!took) break;
    round += 1;
  }
  return out;
}

// 归一化：底面到 y=0、整体高度到 1 m，x/z 以树干基部中心为原点（缺省用包围盒中心；宽展树的冠层可能整体偏向一侧，
// 按包围盒中心摆放会让树干离株位半米）→ { scale, offset }（p' = (p + offset) × scale）
export function normalization(bounds, trunkBase = null) {
  const height = bounds.max[1] - bounds.min[1];
  const scale = height > 1e-9 ? 1 / height : 1;
  const pivotX = trunkBase ? trunkBase[0] : (bounds.min[0] + bounds.max[0]) / 2;
  const pivotZ = trunkBase ? trunkBase[1] : (bounds.min[2] + bounds.max[2]) / 2;
  return {
    scale,
    offset: [-pivotX, -bounds.min[1], -pivotZ],
    height,
    spread: Math.max(bounds.max[0] - bounds.min[0], bounds.max[2] - bounds.min[2])
  };
}

// 树干基部中心：树干顶点里最低 fraction（默认 6%）高度带内的顶点 x/z 均值
export function trunkBaseCenter(positions, fraction = 0.06) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (let index = 1; index < positions.length; index += 3) {
    if (positions[index] < minY) minY = positions[index];
    if (positions[index] > maxY) maxY = positions[index];
  }
  const limit = minY + (maxY - minY) * fraction;
  let sumX = 0;
  let sumZ = 0;
  let count = 0;
  for (let index = 0; index < positions.length; index += 3) {
    if (positions[index + 1] <= limit) {
      sumX += positions[index];
      sumZ += positions[index + 2];
      count += 1;
    }
  }
  return count ? [sumX / count, sumZ / count] : [0, 0];
}

export function normalizePoint(point, { scale, offset }) {
  return [(point[0] + offset[0]) * scale, (point[1] + offset[1]) * scale, (point[2] + offset[2]) * scale];
}

export function normalizationMatrix({ scale, offset }) {
  return [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, offset[0] * scale, offset[1] * scale, offset[2] * scale, 1];
}

// KHR_texture_transform：uv' = offset + R(rotation) · (scale ⊙ uv)
export function applyUvTransform(uv, { offset = [0, 0], scale = [1, 1], rotation = 0 } = {}) {
  const sx = uv[0] * scale[0];
  const sy = uv[1] * scale[1];
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  return [offset[0] + c * sx + s * sy, offset[1] - s * sx + c * sy];
}

// 列主序 4×4 相乘
export function mat4Multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) sum += a[k * 4 + row] * b[column * 4 + k];
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

// 把叶 primitive 变成 sites：并查集分量（顶点不共享时按位置焊接；分量仍太少 / 太大时改用体素簇）→ 定向 → 分层抽样
export function extractSites(positions, indices, { sites: target, log = () => {} } = {}) {
  const vertexCount = positions.length / 3;
  const triCount = Math.floor(indices.length / 3);
  let { labels, count } = connectedComponents(indices, vertexCount);
  let workingIndices = indices;
  log(`叶：${vertexCount} 顶点 / ${triCount} 三角 → ${count} 个连通分量`);
  if (count > triCount * 0.6) {
    const remap = weldByPosition(positions);
    workingIndices = new Uint32Array(indices.length);
    for (let index = 0; index < indices.length; index += 1) workingIndices[index] = remap[indices[index]];
    ({ labels, count } = connectedComponents(workingIndices, vertexCount));
    log(`叶：顶点不共享，按位置焊接后 ${count} 个分量`);
  }
  let stats = componentStats(positions, workingIndices, labels, count);
  const bounds = boundsOf(stats.length ? stats : [{ position: [0, 0, 0] }]);
  const largest = stats.reduce((max, site) => Math.max(max, site.tris), 0);
  if (stats.length < target * 1.5 || largest > triCount * 0.05) {
    // 叶片连成大团：按体素切簇（体素边长按冠层尺寸估：每边 24 格）
    const extent = Math.max(bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]);
    const cell = Math.max(extent / 24, 0.02);
    const clustered = voxelClusters(positions, indices, cell);
    stats = componentStats(positions, indices, null, clustered.count, clustered.triangleLabels);
    log(`叶：分量过少或过大（${count} 个，最大 ${largest} 三角），改用 ${cell.toFixed(3)} m 体素簇 → ${stats.length} 簇`);
  }
  const leafBounds = boundsOf(stats);
  const canopyCenterY = (leafBounds.min[1] + leafBounds.max[1]) / 2;
  const axisX = stats.reduce((sum, site) => sum + site.position[0], 0) / Math.max(stats.length, 1);
  const axisZ = stats.reduce((sum, site) => sum + site.position[2], 0) / Math.max(stats.length, 1);
  const oriented = stats.map((site) => orientOutward(site, { axisX, axisZ, canopyCenterY }));
  const sampled = stratifiedSample(oriented, target, { bounds: leafBounds, center: [axisX, canopyCenterY, axisZ] });
  log(`叶：抽样 ${sampled.length} / ${oriented.length} 个叶位（冠心 y=${canopyCenterY.toFixed(2)}，轴 x=${axisX.toFixed(2)} z=${axisZ.toFixed(2)}）`);
  return { sites: sampled, total: oriented.length, bounds: leafBounds };
}

// —— 贴图烘焙：RGB = diffuse × (0.4 + 0.6 × AO) × gain → JPEG ——
export async function bakeTexture(sharp, { diffuse, ao = null, size, gain = 1, quality = 85 }) {
  const base = await sharp(diffuse).resize(size, size, { fit: "fill" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const pixels = Buffer.from(base.data);
  const channels = base.info.channels;
  let occlusion = null;
  if (ao) {
    const aoRaw = await sharp(ao).resize(size, size, { fit: "fill" }).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
    occlusion = { data: aoRaw.data, channels: aoRaw.info.channels };
  }
  for (let pixel = 0; pixel < size * size; pixel += 1) {
    const shade = occlusion ? 0.4 + 0.6 * (occlusion.data[pixel * occlusion.channels] / 255) : 1;
    for (let channel = 0; channel < 3; channel += 1) {
      const offset = pixel * channels + channel;
      pixels[offset] = Math.max(0, Math.min(255, Math.round(pixels[offset] * shade * gain)));
    }
  }
  return sharp(pixels, { raw: { width: size, height: size, channels } }).jpeg({ quality, mozjpeg: true }).toBuffer();
}

// 原始 gltf JSON：记下三个材质的底色贴图信息，剥掉所有 image / texture / sampler 与材质扩展
export function stripTexturesFromJson(json, materialNames) {
  const stripped = JSON.parse(JSON.stringify(json));
  const info = {};
  for (const name of materialNames) {
    const material = (stripped.materials || []).find((item) => item.name === name);
    if (!material) throw new Error(`找不到材质 ${name}（有：${(stripped.materials || []).map((item) => item.name).join(", ")}）`);
    const baseColor = material.pbrMetallicRoughness?.baseColorTexture;
    const texture = baseColor ? stripped.textures?.[baseColor.index] : null;
    const image = texture ? stripped.images?.[texture.source] : null;
    info[name] = {
      uri: image?.uri || null,
      texCoord: baseColor?.texCoord || 0,
      transform: baseColor?.extensions?.KHR_texture_transform || null,
      doubleSided: Boolean(material.doubleSided)
    };
  }
  for (const material of stripped.materials || []) {
    delete material.normalTexture;
    delete material.occlusionTexture;
    delete material.emissiveTexture;
    delete material.extensions;
    if (material.pbrMetallicRoughness) {
      delete material.pbrMetallicRoughness.baseColorTexture;
      delete material.pbrMetallicRoughness.metallicRoughnessTexture;
    }
  }
  delete stripped.images;
  delete stripped.textures;
  delete stripped.samplers;
  delete stripped.extensionsUsed;
  delete stripped.extensionsRequired;
  return { json: stripped, info };
}

function findPrimitiveByMaterial(root, name) {
  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      if (primitive.getMaterial()?.getName() === name) return { mesh, primitive };
    }
  }
  throw new Error(`没有使用材质 ${name} 的 primitive`);
}

function primitiveTriangles(primitive) {
  const indices = primitive.getIndices();
  const count = indices ? indices.getCount() : primitive.getAttribute("POSITION")?.getCount() || 0;
  return Math.floor(count / 3);
}

function guessAo(diffusePath) {
  if (!diffusePath) return null;
  const candidate = diffusePath.replace(/_diff(_\d+k)?\.(jpe?g|png)$/i, "_ao$1.$2");
  return candidate !== diffusePath && existsSync(candidate) ? candidate : null;
}

export function manifestSnippet({ id, file, heightM, spreadM, triangles, sites, license, source, author }) {
  return {
    [id]: {
      file,
      source: source || "",
      author: author || "",
      license: license || "CC0-1.0",
      heightM: Number(heightM.toFixed(3)),
      spreadM: Number(spreadM.toFixed(3)),
      pivot: "ground-center",
      fit: "height",
      role: "skeleton",
      castShadow: true,
      triangles,
      sites
    }
  };
}

export async function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(error.message);
    console.error(USAGE);
    return 1;
  }
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  const inputPath = resolve(options.input);
  if (!existsSync(inputPath)) {
    console.error(`输入不存在：${inputPath}`);
    return 1;
  }
  const outputPath = options.out ? resolve(options.out) : join(MODELS_DIR, `${options.id}.glb`);
  const log = (message) => console.log(message);
  log(`输入：${inputPath}\n输出：${outputPath}${options.dryRun ? "（dry-run，不写文件）" : ""}`);

  const [{ NodeIO, Accessor, Primitive, TextureInfo, getBounds }, { ALL_EXTENSIONS, EXTMeshoptCompression }, functions, { MeshoptEncoder, MeshoptSimplifier }, sharpModule] =
    await Promise.all([import("@gltf-transform/core"), import("@gltf-transform/extensions"), import("@gltf-transform/functions"), import("meshoptimizer"), import("sharp")]);
  const { dedup, prune, quantize, reorder, simplifyPrimitive, transformMesh, weldPrimitive } = functions;
  const sharp = sharpModule.default || sharpModule;
  await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);

  // 1. 读 JSON，剥掉贴图引用，只带 .bin 喂给 IO
  const rawJson = JSON.parse(readFileSync(inputPath, "utf8"));
  const inputDir = dirname(inputPath);
  const { json, info } = stripTexturesFromJson(rawJson, [options.trunkMaterial, options.branchMaterial, options.leafMaterial]);
  const resources = {};
  for (const buffer of json.buffers || []) {
    if (!buffer.uri) continue;
    resources[buffer.uri] = new Uint8Array(readFileSync(join(inputDir, decodeURIComponent(buffer.uri))));
  }
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
  const document = await io.readJSON({ json, resources });
  const root = document.getRoot();
  const scene = root.getDefaultScene() || root.listScenes()[0];
  if (!scene) throw new Error("模型没有场景");
  const originalBounds = getBounds(scene);
  const trunkBase = trunkBaseCenter(findPrimitiveByMaterial(root, options.trunkMaterial).primitive.getAttribute("POSITION").getArray());
  const norm = normalization(originalBounds, trunkBase);
  log(`原始包围盒：高 ${norm.height.toFixed(3)} m，冠幅 ${norm.spread.toFixed(3)} m；树干基部 (${trunkBase[0].toFixed(3)}, ${trunkBase[1].toFixed(3)})，包围盒中心 (${((originalBounds.min[0] + originalBounds.max[0]) / 2).toFixed(3)}, ${((originalBounds.min[2] + originalBounds.max[2]) / 2).toFixed(3)})`);

  // 2. 叶 → sites（在删掉叶 primitive 之前读）
  const leaf = findPrimitiveByMaterial(root, options.leafMaterial);
  const leafPositions = leaf.primitive.getAttribute("POSITION").getArray();
  const leafIndices = leaf.primitive.getIndices()?.getArray();
  if (!leafIndices) throw new Error("叶 primitive 没有索引");
  const extracted = extractSites(leafPositions instanceof Float32Array ? leafPositions : Float32Array.from(leafPositions), leafIndices, { sites: options.sites, log });
  leaf.mesh.removePrimitive(leaf.primitive);
  leaf.primitive.dispose();

  // 3. 树干 / 分枝：UV 变换烘进顶点 → weld → simplify → 烘焙贴图材质
  const textureFor = async (materialName, aoOverride, label) => {
    const diffuse = info[materialName].uri ? join(inputDir, decodeURIComponent(info[materialName].uri)) : null;
    if (!diffuse || !existsSync(diffuse)) throw new Error(`${label} 底色贴图不存在：${diffuse}`);
    const ao = aoOverride ? resolve(aoOverride) : guessAo(diffuse);
    const jpeg = await bakeTexture(sharp, { diffuse, ao, size: options.texture, gain: options.gain });
    log(`${label} 贴图：${basename(diffuse)}${ao ? ` × ${basename(ao)}` : "（无 AO）"} → ${options.texture}² JPEG ${(jpeg.length / 1024).toFixed(0)} KiB`);
    const texture = document.createTexture(`${options.id}_${label}`).setImage(new Uint8Array(jpeg)).setMimeType("image/jpeg");
    const material = document
      .createMaterial(`${options.id}_${label}`)
      .setBaseColorTexture(texture)
      .setRoughnessFactor(0.95)
      .setMetallicFactor(0)
      .setDoubleSided(info[materialName].doubleSided);
    material.getBaseColorTextureInfo().setWrapS(TextureInfo.WrapMode.REPEAT).setWrapT(TextureInfo.WrapMode.REPEAT);
    return material;
  };
  const processSolid = async (materialName, targetTris, aoOverride, label) => {
    const { primitive } = findPrimitiveByMaterial(root, materialName);
    const meta = info[materialName];
    const source = primitive.getAttribute(`TEXCOORD_${meta.texCoord}`) || primitive.getAttribute("TEXCOORD_0");
    if (source) {
      const uvs = source.getArray();
      const baked = new Float32Array(uvs.length);
      for (let index = 0; index < uvs.length; index += 2) {
        const uv = applyUvTransform([uvs[index], uvs[index + 1]], meta.transform || {});
        baked[index] = uv[0];
        baked[index + 1] = uv[1];
      }
      const accessor = document.createAccessor(`${label}_uv`).setType(Accessor.Type.VEC2).setArray(baked);
      for (const semantic of primitive.listSemantics()) if (semantic.startsWith("TEXCOORD_")) primitive.setAttribute(semantic, null);
      primitive.setAttribute("TEXCOORD_0", accessor);
    }
    for (const semantic of primitive.listSemantics()) if (semantic.startsWith("COLOR_") || semantic.startsWith("TANGENT")) primitive.setAttribute(semantic, null);
    const before = primitiveTriangles(primitive);
    weldPrimitive(primitive);
    let error = 0.01;
    let ratio = Math.min(1, targetTris / Math.max(before, 1));
    if (ratio < 1) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio, error, lockBorder: false });
        const now = primitiveTriangles(primitive);
        if (now <= targetTris * 1.25) break;
        ratio = Math.min(1, targetTris / Math.max(now, 1));
        error *= 2.5;
      }
    }
    const after = primitiveTriangles(primitive);
    log(`${label}：${before} → ${after} 三角（目标 ${targetTris}）`);
    primitive.setMaterial(await textureFor(materialName, aoOverride, label));
    return after;
  };
  const trunkTriangles = await processSolid(options.trunkMaterial, options.trunkTris, options.trunkAo, "trunk");
  const branchTriangles = await processSolid(options.branchMaterial, options.branchTris, options.branchAo, "branches");
  for (const material of root.listMaterials()) {
    if (material.listParents().every((parent) => parent.propertyType === "Root")) material.dispose();
  }

  // 4. 归一化：网格烘进顶点；sites 直接算
  const normalize = normalizationMatrix(norm);
  const stack = scene.listChildren();
  while (stack.length) {
    const node = stack.pop();
    const mesh = node.getMesh();
    if (mesh) {
      transformMesh(mesh, mat4Multiply(normalize, node.getWorldMatrix()));
      node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
    }
    stack.push(...node.listChildren());
  }
  const sites = extracted.sites.map((site) => ({ position: normalizePoint(site.position, norm), normal: site.normal, size: site.size * norm.scale }));
  const sitePositions = new Float32Array(sites.length * 3);
  const siteNormals = new Float32Array(sites.length * 3);
  const siteSizes = new Float32Array(sites.length);
  sites.forEach((site, index) => {
    sitePositions.set(site.position, index * 3);
    siteNormals.set(site.normal, index * 3);
    siteSizes[index] = site.size;
  });
  const sitePrimitive = document
    .createPrimitive()
    .setMode(Primitive.Mode.POINTS)
    .setAttribute("POSITION", document.createAccessor("leaf_sites_position").setType(Accessor.Type.VEC3).setArray(sitePositions))
    .setAttribute("NORMAL", document.createAccessor("leaf_sites_normal").setType(Accessor.Type.VEC3).setArray(siteNormals))
    .setAttribute(SITE_ATTRIBUTE, document.createAccessor("leaf_sites_size").setType(Accessor.Type.SCALAR).setArray(siteSizes));
  const siteMesh = document.createMesh("leaf_sites").addPrimitive(sitePrimitive);
  const siteNode = document.createNode("leaf_sites").setMesh(siteMesh);
  const extras = {
    skeletonId: options.id,
    realHeightM: Number(norm.height.toFixed(4)),
    realSpreadM: Number(norm.spread.toFixed(4)),
    sites: sites.length,
    trunkTriangles,
    branchTriangles,
    // 归一化后树干基部就在原点；运行时按这个点（而不是包围盒中心）把树立在株位上
    trunkBase: [0, 0],
    source: options.source || undefined
  };
  const rootNode = document.createNode(options.id).setExtras(extras);
  for (const child of scene.listChildren()) {
    scene.removeChild(child);
    rootNode.addChild(child);
  }
  rootNode.addChild(siteNode);
  scene.addChild(rootNode);

  // 5. 清理 → 重排 → 量化（保留 _SIZE 浮点）→ meshopt
  await document.transform(dedup(), prune({ keepAttributes: true, keepLeaves: true }));
  await document.transform(
    reorder({ encoder: MeshoptEncoder, target: "size" }),
    quantize({ pattern: /^(POSITION|NORMAL|TEXCOORD_0)$/, quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12, quantizationVolume: "scene" })
  );
  document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const glb = await io.writeBinary(document);
  const finalBounds = getBounds(scene);
  const finalHeight = finalBounds.max[1] - finalBounds.min[1];
  log(`归一化后：高 ${finalHeight.toFixed(4)} m，包围盒底面中心 (${((finalBounds.min[0] + finalBounds.max[0]) / 2).toFixed(4)}, ${finalBounds.min[1].toFixed(4)}, ${((finalBounds.min[2] + finalBounds.max[2]) / 2).toFixed(4)})`);
  log(`产物：${(glb.byteLength / 1024).toFixed(0)} KiB（上限 ${MAX_FILE_BYTES / 1024 / 1024} MB）；树干 ${trunkTriangles} + 分枝 ${branchTriangles} 三角，${sites.length} 个叶位`);
  const snippet = manifestSnippet({
    id: options.id,
    file: basename(outputPath),
    heightM: norm.height,
    spreadM: norm.spread,
    triangles: trunkTriangles + branchTriangles,
    sites: sites.length,
    license: options.license,
    source: options.source,
    author: options.author
  });
  log(`manifest.json 片段：\n${JSON.stringify(snippet, null, 2)}`);
  if (glb.byteLength > MAX_FILE_BYTES) {
    console.error(`产物 ${(glb.byteLength / 1024 / 1024).toFixed(2)} MB 超过 3 MB：请降低 --texture 或 --trunk-tris / --branch-tris`);
    return 3;
  }
  if (!options.dryRun) {
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, glb);
    log(`已写入 ${outputPath}（${statSync(outputPath).size} 字节）`);
  }
  return 0;
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error);
      process.exit(1);
    }
  );
}
