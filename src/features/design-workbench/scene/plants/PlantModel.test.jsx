import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three-stdlib";
import { afterEach, describe, expect, test } from "vitest";

import {
  gltfBounds,
  gltfTriangles,
  manifestSnippet,
  mat4Multiply,
  normalizationMat4,
  packGltf,
  parseArgs,
  readGlb
} from "../../../../../scripts/normalize-plant-model.mjs";
import {
  ACCEPTED_LICENSES,
  PLANT_MODEL_MANIFEST,
  REQUIRED_FIELDS,
  listBundledModelFiles,
  listPlantModelIds,
  modelUrlFor,
  resetPlantModelCache,
  resolvePlantModel,
  validateManifest,
  validateModelEntry
} from "./modelManifest.js";
import {
  assignVariants,
  collectModelParts,
  depthMaterialFor,
  instancePlacement,
  normalizationMatrix,
  specimenJitter,
  specimenShade,
  specimenYaw,
  targetExtent,
  tintedMaterial,
  writeInstances
} from "./modelParts.js";
import { PlantModelCluster, hasPlantModel, preloadPlantModels } from "./PlantModel.jsx";

const MODELS_DIR = join(process.cwd(), "src/assets/plants/models");
const onDisk = (file) => existsSync(join(MODELS_DIR, file));
const urls = { "../../../../assets/plants/models/demo.glb": "/assets/demo-abc.glb" };
const goodEntry = { file: "demo.glb", heightM: 0.4, spreadM: 0.9, pivot: "ground-center", license: "CC0-1.0" };

afterEach(() => resetPlantModelCache());

describe("manifest.json schema", () => {
  test("shipped manifest validates: version 1, every entry has file / heightM / pivot / license and its .glb exists", () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), "src/assets/plants/manifest.json"), "utf8"));
    expect(manifest).toEqual(PLANT_MODEL_MANIFEST);
    expect(manifest.version).toBe(1);
    expect(REQUIRED_FIELDS).toEqual(["file", "heightM", "pivot", "license"]);
    for (const [id, entry] of Object.entries(manifest.models)) {
      for (const field of REQUIRED_FIELDS) expect(entry, `${id}.${field}`).toHaveProperty(field);
      expect(onDisk(entry.file), `models/${entry.file} 必须存在`).toBe(true);
      expect(ACCEPTED_LICENSES).toContain(entry.license);
    }
    expect(validateManifest(manifest, { exists: onDisk })).toEqual([]);
    // 打包的 .glb 必须全部登记（不留孤儿资源）
    const registered = new Set(Object.values(manifest.models).map((entry) => entry.file));
    for (const file of listBundledModelFiles()) expect(registered.has(file), `models/${file} 未登记`).toBe(true);
  });

  test("missing required fields, unknown licence, bad pivot and a file that is not bundled are reported", () => {
    const exists = () => false;
    const errors = validateModelEntry("fern", { spreadM: 1 }, { exists });
    for (const field of REQUIRED_FIELDS) expect(errors.join("\n")).toContain(`缺少必填字段 ${field}`);
    expect(validateModelEntry("fern", goodEntry, { exists }).join("\n")).toContain("文件不存在：models/demo.glb");
    expect(validateModelEntry("fern", { ...goodEntry, license: "CC-BY-NC-4.0" }, { exists: () => true }).join("\n")).toContain("license 只接受");
    expect(validateModelEntry("fern", { ...goodEntry, license: "CC-BY-4.0" }, { exists: () => true }).join("\n")).toContain("CC-BY 资产必须填写 author");
    expect(validateModelEntry("fern", { ...goodEntry, pivot: "root" }, { exists: () => true }).join("\n")).toContain("pivot 只接受");
    expect(validateModelEntry("fern", { ...goodEntry, heightM: 0 }, { exists: () => true }).join("\n")).toContain("heightM 必须是正数");
    expect(validateModelEntry("fern", { ...goodEntry, file: "../x.glb" }, { exists: () => true }).join("\n")).toContain("file 必须是");
    expect(validateModelEntry("fern", { ...goodEntry, variants: [] }, { exists: () => true }).join("\n")).toContain("variants");
    expect(validateModelEntry("fern", { ...goodEntry, tint: { leaf: "green" } }, { exists: () => true }).join("\n")).toContain("tint.leaf");
    expect(validateModelEntry("Fern", goodEntry, { exists: () => true }).join("\n")).toContain("物种 id");
    expect(validateModelEntry("fern", goodEntry, { exists: () => true })).toEqual([]);
    expect(validateManifest({ version: 2, models: {} })).toEqual(["version 必须是 1"]);
    expect(validateManifest({ version: 1, models: [] })).toEqual(["models 必须是对象（物种 id → 条目）"]);
  });

  test("modelUrlFor resolves bundled files only; resolvePlantModel fills defaults and rejects invalid entries", () => {
    expect(modelUrlFor("demo.glb", urls)).toBe("/assets/demo-abc.glb");
    expect(modelUrlFor("other.glb", urls)).toBeNull();
    const manifest = { version: 1, models: { fern: goodEntry, maple: { ...goodEntry, file: "maple.glb" } } };
    const fern = resolvePlantModel("fern", manifest, urls);
    expect(fern).toMatchObject({ id: "fern", url: "/assets/demo-abc.glb", fit: "height", yaw: 0, castShadow: true, receiveShadow: true });
    expect(resolvePlantModel("maple", manifest, urls)).toBeNull();
    expect(resolvePlantModel("rose", manifest, urls)).toBeNull();
    expect(listPlantModelIds(manifest, urls)).toEqual(["fern"]);
  });
});

describe("PlantModel public API with the shipped manifest (fern bundled)", () => {
  test("hasPlantModel is true only for fern; preload de-duplicates URLs and never fetches in test mode", () => {
    expect(hasPlantModel("fern")).toBe(true);
    for (const id of ["maple", "hydrangea", "lavender", "custom-1", "", undefined]) expect(hasPlantModel(id)).toBe(false);
    expect(listPlantModelIds()).toEqual(["fern"]);
    const fern = resolvePlantModel("fern");
    expect(fern.url).toMatch(/fern[^/]*\.glb$/);
    // fit=spread（2C 复审 correctness-2c-01）：扫描蕨高 : 宽 ≈ 1 : 2.3，按高度缩放会把 0.6 m 的蕨铺成 1.4–1.7 m 宽
    expect(fern).toMatchObject({ id: "fern", pivot: "ground-center", fit: "spread", alphaTest: 0.5, castShadow: true, receiveShadow: true, license: "CC0-1.0" });
    expect(fern.variants).toEqual(["fern_02_b", "fern_02_c", "fern_02_a", "fern_02_d"]);
    expect(preloadPlantModels(["fern", "fern", "maple"])).toEqual([fern.url]);
    expect(preloadPlantModels()).toEqual([]);
  });

  test("PlantModelCluster renders null without a model or specimens, an element for fern, and never registers pointer handlers", () => {
    const specimens = [{ id: "fern-1", x: 0, z: 0 }];
    expect(PlantModelCluster({ profile: { id: "maple", matureHeightM: 4 }, specimens, color: "#4a7340" })).toBeNull();
    expect(PlantModelCluster({ profile: { id: "fern", matureHeightM: 0.6 }, specimens: [], color: "#4a7340" })).toBeNull();
    const element = PlantModelCluster({ profile: { id: "fern", matureHeightM: 0.6 }, specimens, color: "#4a7340", selectedIndex: 0 });
    expect(element).not.toBeNull();
    expect(element.props.entry.id).toBe("fern");
    expect(element.props.specimens).toBe(specimens);
    expect(element.props.selectedIndex).toBe(0);
    const source = readFileSync(join(process.cwd(), "src/features/design-workbench/scene/plants/PlantModel.jsx"), "utf8");
    expect(source).not.toMatch(/onPointer(Down|Up|Over|Out|Move)|onClick/);
    expect(source).toContain("useGLTF(entry.url, false, true)");
  });
});

// 用 drei 同款的 three-stdlib GLTFLoader 解析打包好的 .glb。
// - jsdom 环境里全局 ArrayBuffer 是 jsdom 领域的构造器，Node Buffer 的底层 ArrayBuffer 过不了 GLTFLoader 的
//   `data instanceof ArrayBuffer`，所以先拷进一个用全局构造器新建的 ArrayBuffer；
// - jsdom 不解码图片：用 GLTFLoader 的插件钩子 loadTexture 直接给一张空 Texture（几何 / 材质 / 节点名照常解析）。
async function parseShippedGlb(file) {
  const buffer = readFileSync(join(MODELS_DIR, file));
  const array = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(array).set(buffer);
  const loader = new GLTFLoader().register(() => ({
    name: "TEST_STUB_TEXTURES",
    loadTexture: (textureIndex) => {
      const texture = new THREE.Texture();
      texture.name = `stub-texture-${textureIndex}`;
      return Promise.resolve(texture);
    }
  }));
  return new Promise((resolve, reject) => loader.parse(array, "", resolve, reject));
}

describe("shipped fern.glb end to end", () => {
  test("GLTFLoader parses four named variants with one MASK double-sided base-colour-only material", async () => {
    const gltf = await parseShippedGlb("fern.glb");
    expect(gltf.scene.children.map((child) => child.name)).toEqual(["fern_02_b", "fern_02_c", "fern_02_a", "fern_02_d"]);
    const materials = new Set();
    gltf.scene.traverse((object) => {
      if (object.isMesh) materials.add(object.material);
    });
    expect(materials.size).toBe(1);
    const [material] = materials;
    expect(material.name).toBe("fern_02");
    expect(material.alphaTest).toBe(0.5);
    expect(material.transparent).toBe(false);
    expect(material.side).toBe(THREE.DoubleSide);
    expect(material.metalness).toBe(0);
    expect(material.map).toBeTruthy();
    expect(material.normalMap).toBeNull();
    expect(material.roughnessMap).toBeNull();
    expect(material.aoMap).toBeNull();
  });

  test("runtime normalisation: every variant becomes one unit-spread ground-centred part, 6232 triangles in total", async () => {
    const gltf = await parseShippedGlb("fern.glb");
    const entry = resolvePlantModel("fern");
    const variants = collectModelParts(gltf.scene, entry);
    expect(variants.map((variant) => variant.name)).toEqual(entry.variants);
    let triangles = 0;
    for (const variant of variants) {
      expect(variant.parts).toHaveLength(1);
      const [part] = variant.parts;
      expect(part.materialName).toBe("fern_02");
      const box = part.geometry.boundingBox;
      expect(box.min.y).toBeCloseTo(0, 5);
      // fit=spread：xz 最大边归一到 1 m，高度随扫描比例落在 0.36–0.47（高 : 宽 ≈ 1 : 2.1–2.8）
      expect(Math.max(box.max.x - box.min.x, box.max.z - box.min.z)).toBeCloseTo(1, 5);
      expect(box.max.y).toBeGreaterThan(0.3);
      expect(box.max.y).toBeLessThan(0.5);
      expect((box.min.x + box.max.x) / 2).toBeCloseTo(0, 5);
      expect((box.min.z + box.max.z) / 2).toBeCloseTo(0, 5);
      triangles += part.geometry.index.count / 3;
      const material = tintedMaterial(part.sourceMaterial, entry, "#4a7340", { materialName: part.materialName });
      expect(material.alphaTest).toBe(0.5);
      expect(material.side).toBe(THREE.DoubleSide);
      expect(material.map).toBe(part.sourceMaterial.map);
      expect(material.color.getHexString()).toBe("ffffff"); // 清单没有 tint：扫描底色不受选色影响
      const depth = depthMaterialFor(material);
      expect(depth.map).toBe(material.map);
      expect(depth.alphaTest).toBe(0.5);
      expect(depth.side).toBe(THREE.DoubleSide);
    }
    expect(triangles).toBe(entry.triangles);
    // 一株成株 0.6 m 冠幅的观赏蕨：按冠幅缩放，渲染出的 xz 尺寸 ≤ 目录冠幅 × 抖动上限 1.07 × 1.1（不再是 1.3–1.7 m 的大蕨）
    const profile = { id: "fern", matureHeightM: 0.6, matureSpreadM: 0.6 };
    const placement = instancePlacement({ x: 1, y: 0.2, z: 2 }, 0, entry, profile);
    expect(placement.scale).toBeCloseTo(0.6 * specimenJitter(0), 9);
    for (let index = 0; index < 8; index += 1) {
      const { scale } = instancePlacement({ x: 0, y: 0, z: 0 }, index, entry, profile);
      for (const variant of variants) {
        const box = variant.parts[0].geometry.boundingBox;
        const extent = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * scale;
        expect(extent, `${variant.name} #${index}`).toBeLessThanOrEqual(profile.matureSpreadM * 1.1);
        expect(box.max.y * scale, `${variant.name} #${index} 高度`).toBeGreaterThan(0.2);
        expect(box.max.y * scale, `${variant.name} #${index} 高度`).toBeLessThan(profile.matureHeightM);
      }
    }
    // 选中株：明暗乘 SELECTED_SHADE
    expect(instancePlacement({ x: 0, y: 0, z: 0 }, 2, entry, profile, { selectedIndex: 2, selectedShade: 1.28 }).shade).toBeCloseTo(specimenShade(2) * 1.28, 9);
    expect(instancePlacement({ x: 0, y: 0, z: 0 }, 1, entry, profile, { selectedIndex: 2, selectedShade: 1.28 }).shade).toBeCloseTo(specimenShade(1), 9);
    expect(assignVariants(Array.from({ length: 6 }, (_, index) => ({ id: `f${index}` })), variants.length).map((bucket) => bucket.length)).toEqual([2, 2, 1, 1]);
  });
});

function twoClumpScene() {
  const root = new THREE.Group();
  root.name = "Scene";
  const material = new THREE.MeshStandardMaterial({ name: "fern_02", color: "#ffffff", alphaTest: 0.3 });
  const big = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.4, 0.6), material);
  big.name = "clump_a";
  big.position.set(0, 0.2 - 0.03, 0); // 底面在 y = -0.03（扫描件常见：根部略低于地面）
  const small = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.4), material);
  small.name = "clump_b";
  small.position.set(1, 0.1, 1);
  root.add(big, small);
  return { root, material };
}

describe("model normalisation and part collection", () => {
  test("normalizationMatrix moves the ground centre to the origin and scales the height to 1 m", () => {
    const box = new THREE.Box3(new THREE.Vector3(-0.5, -0.03, 1), new THREE.Vector3(0.3, 0.37, 1.6));
    const matrix = normalizationMatrix(box, { pivot: "ground-center", fit: "height" });
    const after = box.clone().applyMatrix4(matrix);
    expect(after.min.y).toBeCloseTo(0, 6);
    expect(after.max.y).toBeCloseTo(1, 6);
    expect((after.min.x + after.max.x) / 2).toBeCloseTo(0, 6);
    expect((after.min.z + after.max.z) / 2).toBeCloseTo(0, 6);
    expect(after.max.x - after.min.x).toBeCloseTo(0.8 / 0.4, 6);
    const spread = box.clone().applyMatrix4(normalizationMatrix(box, { fit: "spread" }));
    expect(Math.max(spread.max.x - spread.min.x, spread.max.z - spread.min.z)).toBeCloseTo(1, 6);
    const centred = box.clone().applyMatrix4(normalizationMatrix(box, { pivot: "center" }));
    expect(centred.min.y).toBeCloseTo(-0.5, 6);
    const yawed = new THREE.Vector3(1, 0, 0).applyMatrix4(normalizationMatrix(new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1, 1)), { yaw: Math.PI / 2 }));
    expect(yawed.z).toBeCloseTo(-1, 6);
  });

  test("without variants the whole scene is one variant with one part per mesh, baked to unit height", () => {
    const { root } = twoClumpScene();
    const variants = collectModelParts(root, { pivot: "ground-center", fit: "height" });
    expect(variants).toHaveLength(1);
    expect(variants[0].parts.map((part) => part.name)).toEqual(["clump_a", "clump_b"]);
    expect(variants[0].parts.every((part) => part.materialName === "fern_02")).toBe(true);
    const union = new THREE.Box3();
    for (const part of variants[0].parts) union.union(part.geometry.boundingBox);
    expect(union.min.y).toBeCloseTo(0, 6);
    expect(union.max.y).toBeCloseTo(1, 6);
    expect((union.min.x + union.max.x) / 2).toBeCloseTo(0, 6);
    // 原场景几何不被改动
    root.children[0].geometry.computeBoundingBox();
    expect(root.children[0].geometry.boundingBox.max.y).toBeCloseTo(0.2, 6);
  });

  test("variants normalise each named node on its own; unknown names fall back to the whole scene", () => {
    const { root } = twoClumpScene();
    const variants = collectModelParts(root, { variants: ["clump_b", "clump_a"] });
    expect(variants.map((variant) => variant.name)).toEqual(["clump_b", "clump_a"]);
    for (const variant of variants) {
      expect(variant.parts).toHaveLength(1);
      const box = variant.parts[0].geometry.boundingBox;
      expect(box.min.y).toBeCloseTo(0, 6);
      expect(box.max.y).toBeCloseTo(1, 6);
      expect((box.min.x + box.max.x) / 2).toBeCloseTo(0, 6);
      expect((box.min.z + box.max.z) / 2).toBeCloseTo(0, 6);
    }
    expect(collectModelParts(root, { variants: ["nope"] })).toHaveLength(1);
  });

  test("tintedMaterial clones per group: selection colour / hex / alphaTest, source untouched; depth material shares map + alphaTest", () => {
    const { material } = twoClumpScene();
    material.map = new THREE.Texture();
    const selected = tintedMaterial(material, { tint: { fern_02: "selection" }, alphaTest: 0.5 }, "#4a7340");
    expect(selected).not.toBe(material);
    expect(selected.color.getHexString()).toBe("4a7340");
    expect(selected.alphaTest).toBe(0.5);
    expect(selected.map).toBe(material.map);
    expect(material.color.getHexString()).toBe("ffffff");
    expect(material.alphaTest).toBe(0.3);
    const fixed = tintedMaterial(material, { tint: { fern_02: "#ff0000" } }, "#4a7340");
    expect(fixed.color.getHexString()).toBe("ff0000");
    const untinted = tintedMaterial(material, { tint: { other: "selection" } }, "#4a7340");
    expect(untinted.color.getHexString()).toBe("ffffff");
    const depth = depthMaterialFor(selected);
    expect(depth.map).toBe(material.map);
    expect(depth.alphaTest).toBe(0.5);
    expect(depth.depthPacking).toBe(THREE.RGBADepthPacking);
    expect(tintedMaterial(null, {}, "#4a7340").isMeshStandardMaterial).toBe(true);
  });
});

describe("instance placement", () => {
  test("deterministic jitter / yaw / shade within range; scale follows mature height (or spread) × jitter", () => {
    for (let index = 0; index < 60; index += 1) {
      expect(specimenJitter(index)).toBeGreaterThanOrEqual(0.93 - 1e-9);
      expect(specimenJitter(index)).toBeLessThan(1.07);
      expect(specimenYaw(index)).toBeGreaterThanOrEqual(0);
      expect(specimenYaw(index)).toBeLessThan(Math.PI * 2);
      expect(specimenShade(index)).toBeGreaterThanOrEqual(0.9);
      expect(specimenShade(index)).toBeLessThanOrEqual(1.05);
    }
    expect(specimenJitter(3)).toBe(specimenJitter(3));
    const entry = { fit: "height", heightM: 0.43, spreadM: 0.95 };
    expect(targetExtent(entry, { matureHeightM: 0.6 })).toBe(0.6);
    expect(targetExtent(entry, {})).toBe(0.43);
    expect(targetExtent({ ...entry, fit: "spread" }, { matureSpreadM: 0.7 })).toBe(0.7);
    const placement = instancePlacement({ x: 1.5, y: 0.82, z: -2 }, 4, entry, { matureHeightM: 0.6 });
    expect(placement.position).toEqual([1.5, 0.82, -2]);
    expect(placement.scale).toBeCloseTo(0.6 * specimenJitter(4), 9);
    expect(instancePlacement({ x: 1, z: 2 }, 0, entry, {}).position).toEqual([1, 0, 2]);
  });

  test("assignVariants cycles specimens across variants keeping their original index", () => {
    const specimens = Array.from({ length: 5 }, (_, index) => ({ id: `s${index}`, x: index, z: 0 }));
    const buckets = assignVariants(specimens, 2);
    expect(buckets.map((bucket) => bucket.map(({ index }) => index))).toEqual([[0, 2, 4], [1, 3]]);
    expect(assignVariants(specimens, 1)).toHaveLength(1);
    expect(assignVariants([], 3).every((bucket) => bucket.length === 0)).toBe(true);
  });

  test("writeInstances fills a real InstancedMesh: matrices compose position / yaw / scale, instanceColor carries the shade", () => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(), 3);
    const entry = { fit: "height", heightM: 0.43 };
    const placements = [0, 1, 2].map((index) => instancePlacement({ x: index, y: 0.5, z: -index }, index, entry, { matureHeightM: 0.6 }));
    writeInstances(mesh, placements.slice(0, 2));
    expect(mesh.count).toBe(2);
    expect(mesh.instanceMatrix.version).toBeGreaterThan(0); // needsUpdate = true 会递增 version
    expect(mesh.instanceColor.version).toBeGreaterThan(0);
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    mesh.getMatrixAt(1, matrix);
    matrix.decompose(position, quaternion, scale);
    expect(position.toArray()).toEqual([1, 0.5, -1]);
    expect(scale.x).toBeCloseTo(placements[1].scale, 5); // instanceMatrix 是 Float32
    expect(scale.y).toBeCloseTo(placements[1].scale, 5);
    const heading = new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion); // 绕 Y 轴 yaw：+X → (cos, 0, −sin)
    expect(Math.atan2(-heading.z, heading.x)).toBeCloseTo(placements[1].yaw, 5);
    const color = new THREE.Color();
    mesh.getColorAt(0, color);
    expect(color.r).toBeCloseTo(placements[0].shade, 5);
  });
});

describe("normalize-plant-model.mjs helpers", () => {
  test("parseArgs: positional id + input, flags and validation", () => {
    const options = parseArgs(["fern", "in/fern.gltf", "--keep-nodes", "--ratio", "0.5", "--max-texture", "512", "--pack", "--dry-run", "--license", "CC0-1.0", "--source", "https://x", "--author", "A"]);
    expect(options).toMatchObject({ id: "fern", input: "in/fern.gltf", keepNodes: true, ratio: 0.5, maxTexture: 512, pack: true, dryRun: true, license: "CC0-1.0", source: "https://x", author: "A" });
    expect(parseArgs(["--help"]).help).toBe(true);
    expect(() => parseArgs([])).toThrow("speciesId");
    expect(() => parseArgs(["Fern"])).toThrow("speciesId");
    expect(() => parseArgs(["fern", "--ratio", "2"])).toThrow("--ratio");
    expect(() => parseArgs(["fern", "--bogus"])).toThrow("未知选项");
    expect(() => parseArgs(["fern", "--out"])).toThrow("需要一个值");
  });

  test("normalizationMat4 (column-major) matches three's Matrix4 and mat4Multiply composes like Matrix4.multiply", () => {
    const bounds = { min: [-0.5, -0.03, 1], max: [0.3, 0.37, 1.6] };
    const array = normalizationMat4(bounds, { pivot: "ground-center", fit: "height" });
    const expected = normalizationMatrix(new THREE.Box3(new THREE.Vector3(...bounds.min), new THREE.Vector3(...bounds.max)));
    expected.toArray().forEach((value, index) => expect(array[index]).toBeCloseTo(value, 9));
    const a = new THREE.Matrix4().makeRotationY(0.7).multiply(new THREE.Matrix4().makeTranslation(1, 2, 3));
    const b = new THREE.Matrix4().makeScale(2, 3, 4).multiply(new THREE.Matrix4().makeRotationX(0.3));
    const product = mat4Multiply(a.toArray(), b.toArray());
    a.clone().multiply(b).toArray().forEach((value, index) => expect(product[index]).toBeCloseTo(value, 9));
  });

  test("manifestSnippet reports the original height / spread and optional variants + alphaTest", () => {
    const snippet = manifestSnippet({ id: "fern", file: "fern.glb", bounds: { min: [-0.5, -0.03, -0.4], max: [0.45, 0.4, 0.5] }, triangles: 6232, variants: ["a", "b"], license: "CC0-1.0", source: "https://polyhaven.com/a/fern_02", author: "Rob", alphaTest: 0.5 });
    expect(snippet.fern).toMatchObject({ file: "fern.glb", heightM: 0.43, spreadM: 0.95, pivot: "ground-center", fit: "height", variants: ["a", "b"], alphaTest: 0.5, triangles: 6232, license: "CC0-1.0" });
    expect(validateModelEntry("fern", snippet.fern, { exists: () => true })).toEqual([]);
    expect(manifestSnippet({ id: "x", file: "x.glb", bounds: { min: [0, 0, 0], max: [1, 2, 1] }, variants: [] }).x).not.toHaveProperty("variants");
  });

  test("packGltf embeds .bin and external images into one aligned GLB that readGlb accepts", () => {
    const positions = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
    const bin = Buffer.concat([positions, Buffer.from([0, 0, 1, 0, 2, 0])]); // 3 顶点 + 3 个 uint16 索引 = 42 字节（非 4 对齐）
    const image = Buffer.from("not-really-a-png-but-fine");
    const gltf = {
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, name: "leaf", translation: [0, 0.5, 0] }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
      materials: [{ name: "leaf", alphaMode: "MASK", pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
      textures: [{ source: 0 }],
      images: [{ uri: "textures/leaf.png" }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] },
        { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" }
      ],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 36 },
        { buffer: 0, byteOffset: 36, byteLength: 6 }
      ],
      buffers: [{ byteLength: 42, uri: "leaf.bin" }]
    };
    const resources = { "leaf.bin": bin, "textures/leaf.png": image };
    const { glb, json } = packGltf(gltf, (uri) => resources[uri]);
    expect(glb.length % 4).toBe(0);
    const parsed = readGlb(glb);
    expect(parsed.json.buffers).toEqual([{ byteLength: parsed.binaryLength }]);
    expect(parsed.json.images[0]).toEqual({ mimeType: "image/png", bufferView: 2 });
    expect(parsed.json.bufferViews[2].byteOffset % 4).toBe(0);
    expect(parsed.json.bufferViews[2].byteLength).toBe(image.length);
    expect(parsed.json.bufferViews[1]).toEqual({ buffer: 0, byteOffset: 36, byteLength: 6 });
    expect(json).toEqual(parsed.json);
    expect(gltf.images[0].uri).toBe("textures/leaf.png"); // 输入不被改动
    expect(gltfTriangles(parsed.json)).toBe(1);
    expect(gltfBounds(parsed.json)).toEqual({ min: [0, 0.5, 0], max: [1, 1.5, 0] });
    expect(() => readGlb(Buffer.from("nope"))).toThrow("不是 GLB");
  });
});
