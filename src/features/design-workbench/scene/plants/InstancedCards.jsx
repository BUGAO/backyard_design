// 实例化部件：一个原生 THREE.InstancedMesh 画一个物种组的一个部件（叶卡 / 花卡 / 茎 / 树干 / 足迹卡）。
// instanceMatrix / instanceColor / aBend 在 useLayoutEffect 里由 parts.js 给出的确定性实例列表填满；
// castShadow + customDepthMaterial（同贴图 alpha 裁剪、同风摆）；frustumCulled=false（包围球按原点算，
// 相机一平移整批会被误剔除）。不挂任何指针事件：r3f 只对带 handler 的对象做射线求交，命中仍走 SpecimenHitProxy。
// LOD：相机离组心超过 LOD_FAR_M 时把 count 截到 lod.farCards 比例（实例按株轮流排布，截断后每株都还在）；
// 上次的 LOD 目标记在 ref 里，重填实例后立刻套用，拖拽时远处的组不会在满量与截断之间每 8 帧跳一次。
// 材质生命周期：渲染期创建网格时 issueMaterial（淘汰贴图时视同活着），layout effect 里 retainMaterial 再
// settleIssuedMaterials；卸载时 releaseMaterial（归零后可被淘汰）。
// 已知：开发模式 React.StrictMode 会把 useMemo 回调调两次，多创建一份随即丢弃的 InstancedMesh（几何副本随 GC 回收，
// 未上传 GPU）；生产构建没有这层开销。

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { issueMaterial, releaseMaterial, retainMaterial, settleIssuedMaterials } from "../../foliage.js";
import { LOD_FAR_M } from "./parts.js";
import { registerPart } from "./stats.js";

// —— 共享几何 ——
// 卡：1×1 平面，center 以卡心为原点、base 以底边中点为原点；curved 三段弯曲（顶部后仰，花瓣 / 叶片的立体感）
function curvedPlane(anchor) {
  const geometry = new THREE.PlaneGeometry(1, 1, 1, 3);
  const position = geometry.attributes.position;
  for (let index = 0; index < position.count; index += 1) {
    const t = position.getY(index) + 0.5;
    position.setZ(index, -0.18 * t * t);
  }
  if (anchor === "base") geometry.translate(0, 0.5, 0);
  geometry.computeVertexNormals();
  return geometry;
}

export const CARD_GEOMETRIES = {
  "center:flat": new THREE.PlaneGeometry(1, 1),
  "base:flat": new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0),
  "center:curved": curvedPlane("center"),
  "base:curved": curvedPlane("base")
};
// 茎：底在原点、高 1、顶端收细的五棱柱
export const STEM_GEOMETRY = new THREE.CylinderGeometry(0.55, 1, 1, 5, 1).translate(0, 0.5, 0);

export function cardGeometry(anchor = "center", curved = false) {
  return CARD_GEOMETRIES[`${anchor === "base" ? "base" : "center"}:${curved ? "curved" : "flat"}`];
}

const scratchEuler = new THREE.Euler(0, 0, 0, "YXZ");
const scratchQuaternion = new THREE.Quaternion();
const scratchPosition = new THREE.Vector3();
const scratchScale = new THREE.Vector3();
const scratchMatrix = new THREE.Matrix4();
const scratchColor = new THREE.Color();
export const SELECTED_SHADE = 1.28;

// 把实例列表写进 mesh（矩阵 / 明暗 / 弯向），选中株整体提亮；返回写入的实例数
export function fillInstances(mesh, instances, { selectedSpecimen = null } = {}) {
  const count = Math.min(instances.length, mesh.instanceMatrix.count);
  const bend = mesh.geometry.getAttribute("aBend");
  for (let index = 0; index < count; index += 1) {
    const item = instances[index];
    scratchEuler.set(item.rotation[0], item.rotation[1], item.rotation[2], "YXZ");
    scratchQuaternion.setFromEuler(scratchEuler);
    scratchPosition.set(item.position[0], item.position[1], item.position[2]);
    scratchScale.set(item.scale[0], item.scale[1], item.scale[2] ?? 1);
    scratchMatrix.compose(scratchPosition, scratchQuaternion, scratchScale);
    mesh.setMatrixAt(index, scratchMatrix);
    const shade = (Number.isFinite(item.shade) ? item.shade : 1) * (selectedSpecimen != null && item.specimen === selectedSpecimen ? SELECTED_SHADE : 1);
    mesh.setColorAt(index, scratchColor.setRGB(shade, shade, shade));
    if (bend) {
      const direction = item.bend || [0, 1, 0];
      bend.setXYZ(index, direction[0], direction[1], direction[2]);
    }
  }
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  if (bend) bend.needsUpdate = true;
  // 实例变了就作废包围球：只有带指针事件的祖先（现有乔木的结构 group）才会对它做射线求交，下次求交时按需重算
  mesh.boundingSphere = null;
  return count;
}

export function createInstancedPart(geometry, material, capacity) {
  const own = geometry.clone();
  own.setAttribute("aBend", new THREE.InstancedBufferAttribute(new Float32Array(Math.max(capacity, 1) * 3), 3));
  const mesh = new THREE.InstancedMesh(own, material, Math.max(capacity, 1));
  mesh.frustumCulled = false;
  mesh.receiveShadow = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

export function InstancedCards({
  geometry,
  material,
  depthMaterial = null,
  instances,
  castShadow = true,
  visible = true,
  selectedSpecimen = null,
  center = null,
  lod = null,
  renderOrder = 0,
  name = "instanced-part"
}) {
  const capacity = instances.length;
  const mesh = useMemo(() => {
    issueMaterial(material);
    issueMaterial(depthMaterial);
    return createInstancedPart(geometry, material, capacity);
  }, [geometry, material, depthMaterial, capacity]);
  const fullCount = useRef(0);
  const lodTarget = useRef(null);
  const frame = useRef(0);

  useLayoutEffect(() => {
    retainMaterial(material);
    retainMaterial(depthMaterial);
    settleIssuedMaterials();
    return () => {
      releaseMaterial(material);
      releaseMaterial(depthMaterial);
    };
  }, [material, depthMaterial]);

  useEffect(() => {
    const unregister = registerPart(mesh);
    return () => {
      unregister();
      mesh.geometry.dispose();
      mesh.dispose();
    };
  }, [mesh]);

  useLayoutEffect(() => {
    // three 只认 undefined（null 也会被当成自定义深度材质）
    mesh.customDepthMaterial = depthMaterial || undefined;
    mesh.castShadow = castShadow;
    mesh.renderOrder = renderOrder;
    mesh.visible = visible;
    mesh.name = name;
  }, [mesh, depthMaterial, castShadow, renderOrder, visible, name]);

  useLayoutEffect(() => {
    fullCount.current = fillInstances(mesh, instances, { selectedSpecimen });
    // 重填后立刻套用上次的 LOD 目标（fillInstances 把 count 写回满量）
    if (lodTarget.current != null) mesh.count = Math.min(fullCount.current, Math.max(1, Math.round(fullCount.current * lodTarget.current)));
  }, [mesh, instances, selectedSpecimen]);

  useFrame(({ camera }) => {
    frame.current += 1;
    if (frame.current % 8) return;
    const full = fullCount.current;
    let ratio = null;
    if (lod && center && !camera.isOrthographicCamera && Number.isFinite(lod.farCards) && lod.farCards < 1) {
      const distance = Math.hypot(camera.position.x - center[0], camera.position.y - center[1], camera.position.z - center[2]);
      if (distance > LOD_FAR_M) ratio = lod.farCards;
    }
    lodTarget.current = ratio;
    const target = ratio == null ? full : Math.max(1, Math.round(full * ratio));
    if (mesh.count !== target) mesh.count = target;
  });

  return <primitive object={mesh} />;
}
