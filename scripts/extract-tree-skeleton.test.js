import { describe, expect, test } from "vitest";

import {
  applyUvTransform,
  boundsOf,
  componentStats,
  connectedComponents,
  extractSites,
  manifestSnippet,
  mat4Multiply,
  normalization,
  normalizationMatrix,
  normalizePoint,
  orientOutward,
  parseArgs,
  stratifiedSample,
  stripTexturesFromJson,
  trunkBaseCenter,
  voxelClusters,
  weldByPosition
} from "./extract-tree-skeleton.mjs";

// 合成叶：count 片朝向随机的小方叶（两个三角，顶点各自独立），散在 [-1,1]³ 的冠层里，中心 (0, 2, 0)
function syntheticLeaves(count, { shared = true, seed = 7 } = {}) {
  let state = seed;
  const random = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const positions = [];
  const indices = [];
  for (let leaf = 0; leaf < count; leaf += 1) {
    const cx = (random() - 0.5) * 2;
    const cy = 2 + (random() - 0.5) * 2;
    const cz = (random() - 0.5) * 2;
    const h = 0.05;
    const corners = [
      [cx - h, cy, cz - h],
      [cx + h, cy, cz - h],
      [cx + h, cy, cz + h],
      [cx - h, cy, cz + h]
    ];
    const base = positions.length / 3;
    if (shared) {
      positions.push(...corners.flat());
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      positions.push(...corners[0], ...corners[1], ...corners[2], ...corners[0], ...corners[2], ...corners[3]);
      indices.push(base, base + 1, base + 2, base + 3, base + 4, base + 5);
    }
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

describe("参数", () => {
  test("必填项与默认值", () => {
    const options = parseArgs(["tree-upright", "in.gltf", "--trunk-material", "t", "--branch-material", "b", "--leaf-material", "l", "--sites", "500", "--dry-run"]);
    expect(options).toMatchObject({ id: "tree-upright", input: "in.gltf", trunkTris: 6000, branchTris: 14000, sites: 500, texture: 512, dryRun: true, license: "CC0-1.0" });
    expect(() => parseArgs(["Tree", "in.gltf"])).toThrow(/skeletonId/);
    expect(() => parseArgs(["tree", "in.gltf", "--trunk-material", "t", "--branch-material", "b"])).toThrow(/leaf-material/);
    expect(() => parseArgs(["tree", "in.gltf", "--trunk-material", "t", "--branch-material", "b", "--leaf-material", "l", "--sites", "0"])).toThrow(/sites/);
    expect(() => parseArgs(["tree", "in.gltf", "--trunk-material", "t", "--branch-material", "b", "--leaf-material", "l", "--bogus"])).toThrow(/未知选项/);
  });

  test("manifest 片段带 role=skeleton 与 sites", () => {
    expect(manifestSnippet({ id: "tree-upright", file: "tree-upright.glb", heightM: 4.5571, spreadM: 4.2923, triangles: 19325, sites: 3000, source: "u", author: "a" })).toEqual({
      "tree-upright": { file: "tree-upright.glb", source: "u", author: "a", license: "CC0-1.0", heightM: 4.557, spreadM: 4.292, pivot: "ground-center", fit: "height", role: "skeleton", castShadow: true, triangles: 19325, sites: 3000 }
    });
  });
});

describe("并查集连通分量与分量统计", () => {
  test("共享顶点的叶片：每片一个分量，质心 / 面积 / 法线正确", () => {
    const { positions, indices } = syntheticLeaves(50);
    const { labels, count } = connectedComponents(indices, positions.length / 3);
    expect(count).toBe(50);
    const stats = componentStats(positions, indices, labels, count);
    expect(stats).toHaveLength(50);
    for (const site of stats) {
      expect(site.tris).toBe(2);
      expect(site.area).toBeCloseTo(0.01, 6);
      expect(site.size).toBeCloseTo(0.1, 6);
      expect(Math.abs(site.normal[1])).toBeCloseTo(1, 6);
      expect(Math.hypot(...site.normal)).toBeCloseTo(1, 6);
    }
    // 质心落在冠层范围内
    const bounds = boundsOf(stats);
    expect(bounds.min[1]).toBeGreaterThan(0.9);
    expect(bounds.max[1]).toBeLessThan(3.1);
  });

  test("顶点不共享时：分量数 ≈ 三角数，按位置焊接后恢复为每片一个分量", () => {
    const { positions, indices } = syntheticLeaves(40, { shared: false });
    const raw = connectedComponents(indices, positions.length / 3);
    expect(raw.count).toBe(80);
    const remap = weldByPosition(positions);
    const welded = Uint32Array.from(indices, (index) => remap[index]);
    expect(connectedComponents(welded, positions.length / 3).count).toBe(40);
  });

  test("extractSites：焊接兜底 + 定向 + 抽样，输出数量正好是目标", () => {
    const { positions, indices } = syntheticLeaves(400, { shared: false });
    const logs = [];
    const { sites, total } = extractSites(positions, indices, { sites: 120, log: (line) => logs.push(line) });
    expect(total).toBe(400);
    expect(sites).toHaveLength(120);
    expect(logs.join("\n")).toContain("按位置焊接");
    for (const site of sites) expect(Math.hypot(...site.normal)).toBeCloseTo(1, 6);
  });

  test("体素簇：叶片连成一团时按体素切簇（三角标签，顶点可共享）", () => {
    // 一个 2×2 的大平面网格（所有三角连通）
    const positions = [];
    const indices = [];
    const n = 9;
    for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) positions.push(i * 0.25, 1, j * 0.25);
    for (let i = 0; i < n - 1; i += 1) {
      for (let j = 0; j < n - 1; j += 1) {
        const a = i * n + j;
        indices.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
      }
    }
    const pos = Float32Array.from(positions);
    const idx = Uint32Array.from(indices);
    expect(connectedComponents(idx, n * n).count).toBe(1);
    const clusters = voxelClusters(pos, idx, 0.5);
    expect(clusters.count).toBe(16);
    const stats = componentStats(pos, idx, null, clusters.count, clusters.triangleLabels);
    expect(stats).toHaveLength(16);
    expect(stats.reduce((sum, site) => sum + site.tris, 0)).toBe(idx.length / 3);
    const { sites } = extractSites(pos, idx, { sites: 8 });
    expect(sites).toHaveLength(8);
  });
});

describe("法线定向、分层抽样、归一化", () => {
  test("orientOutward：冠心以上的叶法线朝外偏上，冠心以下朝外（不朝下），已朝外的不动", () => {
    const above = orientOutward({ position: [1, 3, 0], normal: [-1, 0, 0] }, { canopyCenterY: 2 });
    expect(above.normal).toEqual([1, 0, 0]);
    const tilted = orientOutward({ position: [1, 3, 0], normal: [-0.6, -0.8, 0] }, { canopyCenterY: 2 });
    expect(tilted.normal[0]).toBeGreaterThan(0);
    expect(tilted.normal[1]).toBeGreaterThan(0);
    const below = orientOutward({ position: [0, 1, 1], normal: [0, 0, 1] }, { canopyCenterY: 2 });
    expect(below.normal).toEqual([0, 0, 1]);
    const belowFlipped = orientOutward({ position: [0, 1, 1], normal: [0, 0, -1] }, { canopyCenterY: 2 });
    expect(belowFlipped.normal).toEqual([0, 0, 1]);
    // 冠心以下参考点等高：朝下的法线不被当成"朝外"翻成朝上，也不翻转（点积为 0 保持）
    const down = orientOutward({ position: [0, 1, 1], normal: [0, -1, 0] }, { canopyCenterY: 2 });
    expect(down.normal).toEqual([0, -1, 0]);
  });

  test("stratifiedSample：各体素轮流取，分布均匀且外壳优先；不足时全取", () => {
    const sites = [];
    for (let i = 0; i < 20; i += 1) for (let j = 0; j < 20; j += 1) sites.push({ position: [i / 19, j / 19, 0.5], normal: [0, 1, 0], size: 0.1 });
    const picked = stratifiedSample(sites, 64, { grid: 8 });
    expect(picked).toHaveLength(64);
    // 8×8 个体素（z 方向只有一层）各取一个：每个 x 体素恰好 8 个
    const perColumn = new Map();
    for (const site of picked) {
      const cell = Math.min(7, Math.floor(site.position[0] * 8));
      perColumn.set(cell, (perColumn.get(cell) || 0) + 1);
    }
    expect([...perColumn.values()]).toEqual(Array(8).fill(8));
    // 外壳优先：第一轮取到的点比中心远
    const center = [0.5, 0.5, 0.5];
    const distance = (site) => Math.hypot(site.position[0] - center[0], site.position[1] - center[1]);
    const shellFirst = stratifiedSample(sites, 4, { grid: 2 });
    for (const site of shellFirst) expect(distance(site)).toBeGreaterThan(0.6);
    expect(stratifiedSample(sites.slice(0, 5), 10)).toHaveLength(5);
  });

  test("normalization：底面到 0、高 1 m、x/z 以树干基部为原点；矩阵与点变换一致", () => {
    const bounds = { min: [-1, -0.02, -2], max: [3, 3.98, 2] };
    const norm = normalization(bounds, [0.5, -1]);
    expect(norm.height).toBeCloseTo(4, 9);
    expect(norm.spread).toBeCloseTo(4, 9);
    expect(normalizePoint([0.5, -0.02, -1], norm)).toEqual([0, 0, 0]);
    expect(normalizePoint([0.5, 3.98, -1], norm)[1]).toBeCloseTo(1, 9);
    const matrix = normalizationMatrix(norm);
    const p = [3, 1.98, 2];
    const viaMatrix = [matrix[0] * p[0] + matrix[12], matrix[5] * p[1] + matrix[13], matrix[10] * p[2] + matrix[14]];
    expect(viaMatrix.map((v) => Number(v.toFixed(9)))).toEqual(normalizePoint(p, norm).map((v) => Number(v.toFixed(9))));
    // 缺省 pivot 用包围盒中心
    expect(normalizePoint([1, -0.02, 0], normalization(bounds))).toEqual([0, 0, 0]);
    expect(trunkBaseCenter(Float32Array.from([1, 0, 1, 3, 0, 3, 2, 5, 2]))).toEqual([2, 2]);
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    expect(mat4Multiply(identity, matrix)).toEqual(matrix);
  });

  test("applyUvTransform：offset / scale / rotation 与 KHR_texture_transform 一致", () => {
    expect(applyUvTransform([0.5, 0.5], {})).toEqual([0.5, 0.5]);
    expect(applyUvTransform([0.5, 0.5], { scale: [3, 0.6], offset: [0, 0.4] })).toEqual([1.5, 0.7]);
    const rotated = applyUvTransform([1, 0], { rotation: Math.PI / 2 });
    expect(rotated[0]).toBeCloseTo(0, 9);
    expect(rotated[1]).toBeCloseTo(-1, 9);
  });

  test("stripTexturesFromJson：记下底色贴图信息，剥掉 image / texture / 扩展", () => {
    const json = {
      asset: { version: "2.0" },
      extensionsUsed: ["KHR_texture_transform"],
      extensionsRequired: ["KHR_texture_transform"],
      images: [{ uri: "textures/a.jpg" }, { uri: "textures/b_nor.jpg" }],
      textures: [{ source: 0 }, { source: 1 }],
      materials: [
        { name: "trunk", doubleSided: true, normalTexture: { index: 1 }, pbrMetallicRoughness: { baseColorTexture: { index: 0, texCoord: 1, extensions: { KHR_texture_transform: { scale: [3, 1] } } } } },
        { name: "leaves", alphaMode: "BLEND", pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }
      ]
    };
    const { json: stripped, info } = stripTexturesFromJson(json, ["trunk", "leaves"]);
    expect(info.trunk).toEqual({ uri: "textures/a.jpg", texCoord: 1, transform: { scale: [3, 1] }, doubleSided: true });
    expect(info.leaves).toMatchObject({ uri: "textures/a.jpg", texCoord: 0, transform: null, doubleSided: false });
    expect(stripped.images).toBeUndefined();
    expect(stripped.textures).toBeUndefined();
    expect(stripped.extensionsUsed).toBeUndefined();
    expect(stripped.materials[0].normalTexture).toBeUndefined();
    expect(stripped.materials[0].pbrMetallicRoughness.baseColorTexture).toBeUndefined();
    expect(json.images).toHaveLength(2); // 原对象不动
    expect(() => stripTexturesFromJson(json, ["nope"])).toThrow(/找不到材质 nope/);
  });
});
