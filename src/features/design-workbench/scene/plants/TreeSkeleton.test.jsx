import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { GLTFLoader, MeshoptDecoder } from "three-stdlib";
import { afterEach, describe, expect, test } from "vitest";

import { PLANT_MODEL_MANIFEST, listPlantModelIds, listSkeletonIds, resetPlantModelCache, resolvePlantModel, resolveSkeleton, validateModelEntry } from "./modelManifest.js";
import { hasPlantModel } from "./PlantModel.jsx";
import { recipeFor, normalizeRecipe, FORM_DEFAULTS, TYPE_DEFAULTS } from "./recipes/index.js";
import { skeletonParts } from "./skeletonParts.js";
import { collectSkeleton, preloadSkeletons, skeletonDataFor, skeletonNormalization } from "./TreeSkeleton.jsx";

const MODELS_DIR = join(process.cwd(), "src/assets/plants/models");
const MAX_BYTES = 3 * 1024 * 1024;
const SKELETONS = ["tree-upright", "tree-spreading"];

afterEach(() => resetPlantModelCache());

// drei 同款 three-stdlib GLTFLoader + 内置 meshopt 解码器；jsdom 不解码图片，贴图用空 Texture 顶替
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
  const decoder = typeof MeshoptDecoder === "function" ? MeshoptDecoder() : MeshoptDecoder;
  await decoder.ready;
  loader.setMeshoptDecoder(decoder);
  return new Promise((resolve, reject) => loader.parse(array, "", resolve, reject));
}

describe("清单：role=skeleton 的条目只由 resolveSkeleton 命中", () => {
  test("两份骨架登记合法，文件 ≤ 3 MB；hasPlantModel / listPlantModelIds 不把骨架当整株模型", () => {
    for (const id of SKELETONS) {
      const entry = resolveSkeleton(id);
      expect(entry, id).not.toBeNull();
      expect(entry).toMatchObject({ id, role: "skeleton", pivot: "ground-center", fit: "height", license: "CC0-1.0", castShadow: true });
      expect(entry.url).toMatch(new RegExp(`${id}[^/]*\\.glb$`));
      expect(entry.heightM).toBeGreaterThan(3);
      expect(entry.spreadM).toBeGreaterThan(3);
      expect(entry.sites).toBe(3000);
      expect(entry.author).toBeTruthy();
      expect(statSync(join(MODELS_DIR, entry.file)).size).toBeLessThanOrEqual(MAX_BYTES);
      expect(hasPlantModel(id)).toBe(false);
      expect(resolvePlantModel(id)).toBeNull();
    }
    expect(listSkeletonIds().sort()).toEqual(SKELETONS.slice().sort());
    expect(listPlantModelIds()).toEqual(["fern"]);
    expect(resolveSkeleton("fern")).toBeNull();
    expect(resolveSkeleton("nope")).toBeNull();
    expect(resolveSkeleton("")).toBeNull();
    expect(validateModelEntry("x", { ...PLANT_MODEL_MANIFEST.models["tree-upright"], role: "bones" }, { exists: () => true }).join("\n")).toContain("role 只接受");
    expect(validateModelEntry("x", { ...PLANT_MODEL_MANIFEST.models["tree-upright"], sites: -1 }, { exists: () => true }).join("\n")).toContain("sites");
    expect(preloadSkeletons(["tree-upright", "tree-upright", "fern", "nope"])).toEqual([resolveSkeleton("tree-upright").url]);
    expect(preloadSkeletons()).toEqual([]);
  });

  test("配方接线：四种乔木与 tree:* / tree 兜底都指向已打包的骨架；normalizeRecipe 只透传字符串", () => {
    expect(recipeFor({ id: "osmanthus" }).skeleton).toBe("tree-upright");
    expect(recipeFor({ id: "crape-myrtle" }).skeleton).toBe("tree-upright");
    expect(recipeFor({ id: "magnolia" }).skeleton).toBe("tree-upright");
    expect(recipeFor({ id: "maple" }).skeleton).toBe("tree-spreading");
    expect(recipeFor({ id: "custom-maple", type: "tree" }).skeleton).toBe("tree-spreading");
    expect(recipeFor({ id: "existing-tree", type: "tree", form: "round" }).skeleton).toBe("tree-upright");
    expect(recipeFor({ id: "custom-1", type: "tree" }).skeleton).toBe("tree-upright");
    expect(normalizeRecipe(TYPE_DEFAULTS.tree).skeleton).toBe("tree-upright");
    for (const key of Object.keys(FORM_DEFAULTS).filter((name) => name.startsWith("tree:"))) {
      const id = normalizeRecipe(FORM_DEFAULTS[key]).skeleton;
      expect(resolveSkeleton(id), key).not.toBeNull();
    }
    for (const id of ["hydrangea", "lavender", "clematis", "fern"]) expect(recipeFor({ id }).skeleton).toBeNull();
    expect(normalizeRecipe({ silhouette: "dome", leaf: { painter: "ovate", color: "#4f7344", cards: 5, size: 0.1 }, skeleton: 42 }).skeleton).toBeNull();
    expect(normalizeRecipe({ silhouette: "dome", leaf: { painter: "ovate", color: "#4f7344", cards: 5, size: 0.1 }, skeleton: "tree-upright" }).skeleton).toBe("tree-upright");
  });
});

describe("打包的骨架 glb 端到端", () => {
  test.each(SKELETONS)("%s：树干 + 分枝两个网格、一个 leaf_sites 点云、根节点 extras；归一化后高 1 m、树干基部在原点", async (id) => {
    const entry = resolveSkeleton(id);
    const gltf = await parseShippedGlb(entry.file);
    const meshes = [];
    const points = [];
    gltf.scene.traverse((object) => {
      if (object.isPoints) points.push(object);
      else if (object.isMesh) meshes.push(object);
    });
    expect(meshes).toHaveLength(2);
    expect(points).toHaveLength(1);
    expect(points[0].name).toBe("leaf_sites");
    expect(points[0].geometry.getAttribute("_size")).toBeTruthy();
    expect(points[0].geometry.getAttribute("normal")).toBeTruthy();
    expect(points[0].geometry.getAttribute("position").count).toBe(entry.sites);
    const materialNames = meshes.map((mesh) => mesh.material.name).sort();
    expect(materialNames).toEqual([`${id}_branches`, `${id}_trunk`]);
    for (const mesh of meshes) {
      expect(mesh.material.map).toBeTruthy();
      expect(mesh.material.normalMap).toBeNull();
      expect(mesh.material.roughnessMap).toBeNull();
      expect(mesh.material.aoMap).toBeNull();
      expect(mesh.material.metalness).toBe(0);
    }
    const rootNode = gltf.scene.children[0];
    expect(rootNode.userData).toMatchObject({ skeletonId: id, sites: entry.sites, trunkBase: [0, 0] });
    expect(rootNode.userData.realHeightM).toBeCloseTo(entry.heightM, 2);
    expect(rootNode.userData.trunkTriangles + rootNode.userData.branchTriangles).toBe(entry.triangles);

    const skeleton = skeletonDataFor(gltf.scene, entry);
    expect(skeletonDataFor(gltf.scene, entry)).toBe(skeleton);
    expect(skeleton.heightM).toBe(entry.heightM);
    expect(skeleton.spreadM).toBe(entry.spreadM);
    expect(skeleton.sites).toHaveLength(entry.sites);
    expect(skeleton.trunkParts).toHaveLength(2);
    let triangles = 0;
    const union = new THREE.Box3();
    for (const part of skeleton.trunkParts) {
      expect(part.material).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(part.material.roughness).toBe(0.95);
      expect(part.material.map).toBeTruthy();
      triangles += part.geometry.index.count / 3;
      union.union(part.geometry.boundingBox);
    }
    expect(triangles).toBe(entry.triangles);
    // 树干基部（最低 6% 的顶点）在原点附近
    const trunk = skeleton.trunkParts.find((part) => part.material.name === `${id}_trunk`);
    const position = trunk.geometry.getAttribute("position");
    let minY = Infinity;
    for (let index = 0; index < position.count; index += 1) minY = Math.min(minY, position.getY(index));
    let sumX = 0;
    let sumZ = 0;
    let count = 0;
    for (let index = 0; index < position.count; index += 1) {
      if (position.getY(index) <= minY + 0.06) {
        sumX += position.getX(index);
        sumZ += position.getZ(index);
        count += 1;
      }
    }
    expect(Math.abs(sumX / count)).toBeLessThan(0.03);
    expect(Math.abs(sumZ / count)).toBeLessThan(0.03);
    expect(minY).toBeGreaterThan(-0.01);
    // 整树（网格 + 叶位）：底面 0、高 1
    const siteBox = new THREE.Box3();
    for (const site of skeleton.sites) {
      siteBox.expandByPoint(new THREE.Vector3(...site.position));
      expect(Math.hypot(...site.normal)).toBeCloseTo(1, 4);
      expect(site.size).toBeGreaterThan(0);
      expect(site.size).toBeLessThan(0.2);
    }
    union.union(siteBox);
    expect(union.min.y).toBeCloseTo(0, 2);
    expect(union.max.y).toBeCloseTo(1, 2);
    // 叶位在冠层（上半部），法线大体朝外
    expect(siteBox.min.y).toBeGreaterThan(0.25);
    let outward = 0;
    const center = siteBox.getCenter(new THREE.Vector3());
    for (const site of skeleton.sites) {
      const dx = site.position[0] - center.x;
      const dz = site.position[2] - center.z;
      const dy = site.position[1] - Math.min(site.position[1], center.y);
      if (site.normal[0] * dx + site.normal[1] * dy + site.normal[2] * dz >= 0) outward += 1;
    }
    expect(outward / skeleton.sites.length).toBeGreaterThan(0.9);

    // 组合成部件：一株 4 m 的树，树干实例的 y 缩放 ≈ 4，叶卡都落在冠层高度带内
    const profile = { id: "maple", matureHeightM: 4, matureSpreadM: 4 };
    const group = skeletonParts(recipeFor(profile), profile, [{ id: "m1", x: 0, y: 0, z: 0 }], skeleton);
    const trunkPart = group.parts.find((part) => part.name === "trunk");
    expect(trunkPart.model.parts).toBe(skeleton.trunkParts);
    expect(trunkPart.instances[0].scale[1]).toBeGreaterThan(3.6);
    const leaf = group.parts.find((part) => part.name === "leaf");
    for (const card of leaf.instances) {
      expect(card.position[1]).toBeGreaterThan(0.8);
      expect(card.position[1]).toBeLessThan(4.6);
    }
  });

  test("skeletonNormalization：底面到 0、高 1、x/z 以 trunkBase 为原点；collectSkeleton 读 Points 的 _size", () => {
    const box = new THREE.Box3(new THREE.Vector3(-2, -0.1, -1), new THREE.Vector3(2, 3.9, 3));
    const matrix = skeletonNormalization(box, [0.5, 1]);
    const p = new THREE.Vector3(0.5, -0.1, 1).applyMatrix4(matrix);
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(0, 9);
    expect(p.z).toBeCloseTo(0, 9);
    expect(new THREE.Vector3(0.5, 3.9, 1).applyMatrix4(matrix).y).toBeCloseTo(1, 9);
    const centred = new THREE.Vector3(0, -0.1, 1).applyMatrix4(skeletonNormalization(box));
    expect(centred.x).toBeCloseTo(0, 9);
    expect(centred.z).toBeCloseTo(0, 9);

    const root = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2, 0.2), new THREE.MeshStandardMaterial({ name: "t_trunk" }));
    trunk.position.set(1, 1, 0);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([1, 2, 0, 1.5, 2, 0], 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 1, 0, 0], 3));
    geometry.setAttribute("_size", new THREE.Float32BufferAttribute([0.2, 0.4], 1));
    const sites = new THREE.Points(geometry, new THREE.PointsMaterial());
    root.add(trunk, sites);
    root.userData = { trunkBase: [1, 0], realHeightM: 2, realSpreadM: 1 };
    const skeleton = collectSkeleton(root, {});
    expect(skeleton.heightM).toBe(2);
    expect(skeleton.trunkParts).toHaveLength(1);
    expect(skeleton.sites).toHaveLength(2);
    expect(skeleton.sites[0].position.map((v) => Number(v.toFixed(6)))).toEqual([0, 1, 0]);
    expect(skeleton.sites[1].position.map((v) => Number(v.toFixed(6)))).toEqual([0.25, 1, 0]);
    expect(skeleton.sites[0].size).toBeCloseTo(0.1, 6);
    expect(skeleton.sites[1].normal).toEqual([1, 0, 0]);
    expect(skeleton.trunkParts[0].geometry.boundingBox.min.y).toBeCloseTo(0, 9);
    expect(skeleton.trunkParts[0].geometry.boundingBox.max.y).toBeCloseTo(1, 9);
  });
});
