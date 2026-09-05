import { memo, useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";

import { areaContains, areaTopY, resolveSpecimenPositions, surfaceYAt } from "../geometry.js";

// 接触阴影贴片：每株脚下一张径向渐变的暗色圆片，把植株"按"在地面上（实时阴影只有太阳一个方向，株心正下方往往是亮的）。
// 全部株塞进一个 InstancedMesh（一次 draw call，不随株数增长）；贴图是 64px 的 DataTexture（不需要 Canvas，jsdom 也能建）。
// 位置与 Planting 同源：resolveSpecimenPositions + surfaceYAt（床里站在板面上）；落在表面（草坪 / 砾石）上的株抬到表面之上。
// 半径 = 冠幅 × 0.45；y 抬 0.012m 避免与地面 z-fighting。不挂指针事件（r3f 不对它做射线求交），不投不接阴影。
// GardenWorld 只在环绕视角挂载（plan 模式保持纸面）。

export const BLOB_LIFT_M = 0.012;
export const BLOB_RADIUS_FACTOR = 0.45;
export const BLOB_OPACITY = 0.35;
export const BLOB_COLOR = "#1b2a12";
export const BLOB_TEXTURE_SIZE = 64;
// 与 geometry.specimenFootprint 一致的冠幅兜底
export const DEFAULT_SPREAD_M = 0.5;

export function blobRadius(profile) {
  return (profile?.matureSpreadM || DEFAULT_SPREAD_M) * BLOB_RADIUS_FACTOR;
}

// 贴片底面：床里是板面（surfaceYAt），落在表面上的株抬到表面顶（否则被 3cm 高的表面片盖住）
export function blobBaseY(template, x, z) {
  let y = surfaceYAt(template, x, z);
  for (const area of template?.surfaces || []) {
    if (areaContains(area, x, z)) y = Math.max(y, areaTopY(template, "surface", area));
  }
  return y;
}

// 每株一个贴片：{ id, x, y, z, radius }；禁用组 / 零株组跳过
export function layoutContactBlobs(template, state, plantsById) {
  const blobs = [];
  for (const group of state?.plants || []) {
    if (!group?.enabled || !(group.count > 0)) continue;
    const profile = plantsById?.[group.plantId];
    const radius = blobRadius(profile);
    for (const specimen of resolveSpecimenPositions(template, group, profile?.spacingM)) {
      blobs.push({ id: specimen.id, x: specimen.x, y: blobBaseY(template, specimen.x, specimen.z) + BLOB_LIFT_M, z: specimen.z, radius });
    }
  }
  return blobs;
}

// 实例容量按 2 的幂增长（最少 16）：加减几株不用重建 InstancedMesh。
export function blobCapacity(count) {
  return Math.max(16, 2 ** Math.ceil(Math.log2(Math.max(count, 1))));
}

// 径向渐变 alpha：中心 1、边缘 0，(1 − r²)² 曲线（中心实、边缘软）；RGB 全白，颜色由材质 color 决定
export function blobPixels(size = BLOB_TEXTURE_SIZE) {
  const pixels = new Uint8Array(size * size * 4);
  const half = size / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const r = Math.hypot(x + 0.5 - half, y + 0.5 - half) / (half - 0.5);
      const falloff = r >= 1 ? 0 : (1 - r * r) ** 2;
      const offset = (y * size + x) * 4;
      pixels[offset] = 255;
      pixels[offset + 1] = 255;
      pixels[offset + 2] = 255;
      pixels[offset + 3] = Math.round(falloff * 255);
    }
  }
  return pixels;
}

const scratchMatrix = new THREE.Matrix4();

// 把贴片写进 InstancedMesh：半径进缩放、位置进平移；超出容量的被截断（调用方按 blobCapacity 分配，正常不会发生）
export function applyBlobInstances(mesh, blobs) {
  const count = Math.min(blobs.length, mesh.instanceMatrix.count);
  for (let index = 0; index < count; index += 1) {
    const blob = blobs[index];
    scratchMatrix.makeScale(blob.radius, 1, blob.radius).setPosition(blob.x, blob.y, blob.z);
    mesh.setMatrixAt(index, scratchMatrix);
  }
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  return count;
}

// 共享资源（模块级、懒建、不 dispose）：单位方片（2×2，缩放 = 半径）+ 一份材质
let sharedGeometry = null;
let sharedMaterial = null;

export function getBlobGeometry() {
  if (!sharedGeometry) sharedGeometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  return sharedGeometry;
}

export function getBlobMaterial() {
  if (sharedMaterial) return sharedMaterial;
  const texture = new THREE.DataTexture(blobPixels(), BLOB_TEXTURE_SIZE, BLOB_TEXTURE_SIZE, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  sharedMaterial = new THREE.MeshBasicMaterial({
    color: BLOB_COLOR,
    map: texture,
    transparent: true,
    opacity: BLOB_OPACITY,
    depthWrite: false
  });
  sharedMaterial.name = "contact-blob";
  return sharedMaterial;
}

export const ContactBlobs = memo(function ContactBlobs({ state, template, plantsById }) {
  const blobs = useMemo(() => layoutContactBlobs(template, state, plantsById), [template, state, plantsById]);
  const capacity = blobCapacity(blobs.length);
  const mesh = useMemo(() => {
    const instanced = new THREE.InstancedMesh(getBlobGeometry(), getBlobMaterial(), capacity);
    instanced.name = "contact-blobs";
    instanced.count = 0;
    instanced.frustumCulled = false;
    instanced.renderOrder = 1;
    return instanced;
  }, [capacity]);
  useLayoutEffect(() => {
    applyBlobInstances(mesh, blobs);
  }, [mesh, blobs]);
  useEffect(() => () => mesh.dispose(), [mesh]);
  return <primitive object={mesh} />;
});
