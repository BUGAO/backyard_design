// 乔木骨架加载（阶段 3）：scripts/extract-tree-skeleton.mjs 产出的 .glb → { trunkParts, sites, heightM, spreadM }。
//
// 骨架 glb 的约定：根节点下有树干 / 分枝网格（材质 <id>_trunk / <id>_branches，只有底色贴图）与一个 POINTS 网格 leaf_sites
// （属性 POSITION / NORMAL / _SIZE；three 读成 THREE.Points，_SIZE → geometry.attributes._size），根节点 extras 记
// { realHeightM, realSpreadM, sites, trunkTriangles, branchTriangles, trunkBase }。
// 运行时不信任脚本是否已归一化：总是量包围盒——底面 y 到 0、整树高 1 m，x/z 以 extras.trunkBase（缺省包围盒中心）为原点，
// 烘进几何副本与叶位数组；原 gltf 场景不改动。同一骨架被多个物种组共用时几何 / 材质只解析一次（按 scene 引用 WeakMap 缓存），
// InstancedCards 会 clone 几何做每组自己的 InstancedMesh，但材质与贴图共享。
// 材质：从 gltf 材质克隆（MeshStandardMaterial，保留 map），roughness 0.95 / metalness 0；instanceColor 自动生效（明暗抖动 / 选中提亮）。
// preloadSkeletons(ids) 同 preloadPlantModels：预热 useGLTF 缓存，测试模式不发请求。

import { useGLTF } from "@react-three/drei";
import * as THREE from "three";

import { resolveSkeleton } from "./modelManifest.js";

export { resolveSkeleton } from "./modelManifest.js";

export const SITES_NODE = "leaf_sites";

export function preloadSkeletons(skeletonIds = []) {
  const urls = [];
  for (const id of skeletonIds || []) {
    const entry = resolveSkeleton(id);
    if (!entry || urls.includes(entry.url)) continue;
    urls.push(entry.url);
    if (import.meta.env.MODE === "test") continue;
    try {
      useGLTF.preload(entry.url, false, true);
    } catch {
      // 预热失败不影响渲染：SkeletonCluster 自己还会走 useGLTF
    }
  }
  return urls;
}

// 骨架的归一化矩阵：底面到 y=0、高 1 m、x/z 以 trunkBase 为原点（trunkBase 缺省为包围盒底面中心）
export function skeletonNormalization(box, trunkBase = null) {
  const size = box.getSize(new THREE.Vector3());
  const scale = size.y > 1e-6 ? 1 / size.y : 1;
  const pivotX = trunkBase ? trunkBase[0] : (box.min.x + box.max.x) / 2;
  const pivotZ = trunkBase ? trunkBase[1] : (box.min.z + box.max.z) / 2;
  const matrix = new THREE.Matrix4().makeScale(scale, scale, scale);
  matrix.multiply(new THREE.Matrix4().makeTranslation(-pivotX, -box.min.y, -pivotZ));
  return matrix;
}

function readTrunkBase(root) {
  let found = null;
  root.traverse((object) => {
    if (found) return;
    const base = object.userData?.trunkBase;
    if (Array.isArray(base) && base.length >= 2 && base.every((v) => Number.isFinite(v))) found = [base[0], base[1]];
  });
  return found;
}

function readExtras(root) {
  let extras = {};
  root.traverse((object) => {
    if (typeof object.userData?.realHeightM === "number" && !extras.realHeightM) extras = object.userData;
  });
  return extras;
}

// gltf 场景 → 骨架数据（纯 three 调用，测试里可用 GLTFLoader 解析出的场景验证）
export function collectSkeleton(root, entry = {}) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true);
  const normalize = skeletonNormalization(box, readTrunkBase(root));
  const extras = readExtras(root);
  const trunkParts = [];
  const sites = [];
  const position = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  root.traverse((object) => {
    if (!object.geometry) return;
    const world = new THREE.Matrix4().multiplyMatrices(normalize, object.matrixWorld);
    if (object.isPoints) {
      const geometry = object.geometry;
      const positions = geometry.getAttribute("position");
      const normals = geometry.getAttribute("normal");
      const sizes = geometry.getAttribute("_size");
      normalMatrix.getNormalMatrix(world);
      const uniform = new THREE.Vector3().setFromMatrixColumn(world, 1).length();
      for (let index = 0; index < positions.count; index += 1) {
        position.fromBufferAttribute(positions, index).applyMatrix4(world);
        if (normals) direction.fromBufferAttribute(normals, index).applyMatrix3(normalMatrix).normalize();
        else direction.set(0, 1, 0);
        sites.push({
          position: [position.x, position.y, position.z],
          normal: [direction.x, direction.y, direction.z],
          size: (sizes ? sizes.getX(index) : 0.03) * uniform
        });
      }
      return;
    }
    if (!object.isMesh) return;
    const geometry = object.geometry.clone();
    geometry.applyMatrix4(world);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const source = Array.isArray(object.material) ? object.material[0] : object.material;
    trunkParts.push({ name: object.name || source?.name || `part-${trunkParts.length}`, geometry, material: skeletonMaterial(source) });
  });
  const heightM = Number(entry.heightM) || Number(extras.realHeightM) || 1;
  const spreadM = Number(entry.spreadM) || Number(extras.realSpreadM) || heightM;
  return { trunkParts, sites, heightM, spreadM, extras };
}

// 骨架材质：保留底色贴图，风格化粗糙度；每个骨架 part 一份（不按组克隆，多组共享）。
// 一律单面：扫描件的树干 / 分枝都是闭合管体，双面只会多编译一份 program（预算 < 20，默认设计已到 19）
export function skeletonMaterial(source) {
  const material = new THREE.MeshStandardMaterial({
    map: source?.map || null,
    color: source?.color ? source.color.clone() : new THREE.Color("#7a6552"),
    roughness: 0.95,
    metalness: 0,
    side: THREE.FrontSide
  });
  material.name = source?.name || "skeleton";
  if (material.map) material.map.colorSpace = THREE.SRGBColorSpace;
  return material;
}

const cache = new WeakMap();

// 按 gltf 场景 × 清单条目缓存：同一骨架被多个物种组共用时几何 / 材质只解析一次
export function skeletonDataFor(scene, entry) {
  let byEntry = cache.get(scene);
  if (!byEntry) {
    byEntry = new Map();
    cache.set(scene, byEntry);
  }
  const key = entry?.id || "skeleton";
  if (!byEntry.has(key)) byEntry.set(key, collectSkeleton(scene, entry));
  return byEntry.get(key);
}

// hook：加载骨架 glb（挂起时由外层 Suspense 显示程序化集群）
export function useSkeleton(entry) {
  const gltf = useGLTF(entry.url, false, true);
  return skeletonDataFor(gltf.scene, entry);
}
