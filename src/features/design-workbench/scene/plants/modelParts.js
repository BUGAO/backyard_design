import * as THREE from "three";

// —— glTF 模型 → 实例化 part 的纯函数层（无 React、无 DOM）——
// PlantModel.jsx 只做 hook 与 InstancedMesh 装配，几何归一化 / 变体拆分 / 实例摆放都在这里，方便单测。
//
// 归一化约定：不依赖脚本是否已归一化——运行时总是量包围盒，把 pivot（默认包围盒底面中心）移到原点、
// 缩放到 1 m（fit=height 按高度，fit=spread 按 xz 最大边），再按清单 yaw 绕 Y 轴偏转；
// 每株再按成株高度（或冠幅）× 抖动系数缩放。这样脚本归一化过的 .glb 与原始 .glb 结果一致。

const TWO_PI = Math.PI * 2;

// 与旧 GardenPlant 相同的确定性抖动：序号 → [1 - spread/2, 1 + spread/2)
export function specimenJitter(index, spread = 0.14) {
  return 1 - spread / 2 + (((index * 37) % 100) / 100) * spread;
}

export function specimenYaw(index) {
  return (index * 1.7) % TWO_PI;
}

// 确定性明暗抖动（0.9–1.05），写进 instanceColor 让同种多株不是一个色
export function specimenShade(index) {
  return 0.9 + (((index * 53 + 17) % 100) / 100) * 0.15;
}

// 包围盒 → 归一化矩阵 M = R(yaw) · S(1/extent) · T(-pivot)
export function normalizationMatrix(box, { pivot = "ground-center", fit = "height", yaw = 0 } = {}) {
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const extent = fit === "spread" ? Math.max(size.x, size.z) : size.y;
  const scale = extent > 1e-6 ? 1 / extent : 1;
  const pivotPoint = pivot === "center" ? center : new THREE.Vector3(center.x, box.min.y, center.z);
  const matrix = new THREE.Matrix4().makeRotationY(yaw || 0);
  matrix.multiply(new THREE.Matrix4().makeScale(scale, scale, scale));
  matrix.multiply(new THREE.Matrix4().makeTranslation(-pivotPoint.x, -pivotPoint.y, -pivotPoint.z));
  return matrix;
}

// 变体根节点：清单 variants 里能找到的节点；一个都找不到（或未配置）时整个场景就是唯一变体。
export function variantRoots(root, entry) {
  const names = Array.isArray(entry?.variants) ? entry.variants : [];
  const found = names.map((name) => root.getObjectByName(name)).filter(Boolean);
  return found.length > 0 ? found : [root];
}

// 场景 → 变体列表，每个变体 = { name, index, parts: [{ name, materialName, geometry, sourceMaterial }] }
// 几何按 (归一化矩阵 × 节点世界矩阵) 烘焙成独立副本（原 gltf 场景不被改动，可被多个组共用）。
export function collectModelParts(root, entry = {}) {
  root.updateMatrixWorld(true);
  return variantRoots(root, entry).map((variantRoot, index) => {
    const box = new THREE.Box3().setFromObject(variantRoot, true);
    const normalize = normalizationMatrix(box, entry);
    const parts = [];
    variantRoot.traverse((object) => {
      if (!object.isMesh || !object.geometry) return;
      const geometry = object.geometry.clone();
      geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(normalize, object.matrixWorld));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      const sourceMaterial = Array.isArray(object.material) ? object.material[0] : object.material;
      parts.push({
        name: object.name || geometry.name || `part-${parts.length}`,
        materialName: sourceMaterial?.name || "",
        geometry,
        sourceMaterial: sourceMaterial || null
      });
    });
    return { name: variantRoot.name || `variant-${index}`, index, parts, size: box.getSize(new THREE.Vector3()) };
  });
}

// 清单 tint / alphaTest → 该组专属的材质副本（贴图共享，不 dispose 贴图）。
export function tintedMaterial(sourceMaterial, entry, selectionColor, { materialName = sourceMaterial?.name || "" } = {}) {
  const material = sourceMaterial && typeof sourceMaterial.clone === "function" ? sourceMaterial.clone() : new THREE.MeshStandardMaterial({ color: "#6f9c61" });
  if (entry?.alphaTest !== undefined) {
    material.alphaTest = entry.alphaTest;
    material.transparent = false;
  }
  const spec = entry?.tint?.[materialName];
  if (spec && material.color) {
    material.color.set(spec === "selection" ? selectionColor || "#6f9c61" : spec);
  }
  material.needsUpdate = true;
  return material;
}

// 阴影用深度材质：与主材质共用 alpha 裁剪贴图，实例化时 three 自动加 instancing define。
export function depthMaterialFor(material) {
  return new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: material?.map || null,
    alphaTest: material?.alphaTest || 0,
    side: material?.side ?? THREE.FrontSide
  });
}

// 每株的目标尺寸：fit=height 用成株高度，fit=spread 用成株冠幅；缺档案时退回清单登记的真实尺寸。
export function targetExtent(entry, profile) {
  if (entry?.fit === "spread") return Math.max(profile?.matureSpreadM || entry?.spreadM || 0.5, 0.15);
  return Math.max(profile?.matureHeightM || entry?.heightM || 0.5, 0.15);
}

// 单株摆放：位置来自 specimen（y 缺省为 0，Planting 传入 surfaceYAt 的结果）、偏转与缩放按序号确定；
// selectedIndex 指向的那株明暗乘 selectedShade（与配方集群的选中提亮一致）。
export function instancePlacement(specimen, index, entry, profile, { selectedIndex = null, selectedShade = 1 } = {}) {
  const scale = targetExtent(entry, profile) * specimenJitter(index);
  return {
    position: [specimen?.x || 0, specimen?.y || 0, specimen?.z || 0],
    yaw: specimenYaw(index),
    scale,
    shade: specimenShade(index) * (selectedIndex != null && index === selectedIndex ? selectedShade : 1)
  };
}

// 多变体轮换：第 i 株用第 i % n 个变体；返回每个变体的 [{ specimen, index }]。
export function assignVariants(specimens, variantCount) {
  const count = Math.max(1, variantCount | 0);
  const buckets = Array.from({ length: count }, () => []);
  (specimens || []).forEach((specimen, index) => buckets[index % count].push({ specimen, index }));
  return buckets;
}

// 把摆放写进 InstancedMesh（矩阵 + instanceColor 明暗抖动）；纯 three 调用，测试里可用真实 InstancedMesh 验证。
export function writeInstances(mesh, placements) {
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  placements.forEach((placement, slot) => {
    position.fromArray(placement.position);
    quaternion.setFromAxisAngle(up, placement.yaw);
    scale.setScalar(placement.scale);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(slot, matrix);
    mesh.setColorAt(slot, color.setScalar(placement.shade ?? 1));
  });
  mesh.count = placements.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

// 模型不参与射线求交（命中走 SpecimenHitProxy），r3f 也不会给没有事件的对象做射线检测——双保险。
export function noopRaycast() {}
