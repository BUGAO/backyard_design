import * as THREE from "three";

import { clientToNdc, groundHitAlongRay } from "./pointerToGround.js";

// 相机 + 屏幕坐标 → 射线 / 地面点。按下、移动、HTML5 drop 三处共用这一条路径：
// clientX/Y → NDC → camera（透视 / 正交由 three 的 Raycaster 分支处理）。
// 内部持有私有 Raycaster，不污染 r3f 的 state.raycaster。

const raycaster = new THREE.Raycaster();
const ndcVector = new THREE.Vector2();

export function rayFromCamera(camera, ndc) {
  if (!camera) return null;
  // 防御：切换正交相机后的第一帧，矩阵可能尚未更新。
  camera.updateMatrixWorld();
  ndcVector.set(ndc.x, ndc.y);
  raycaster.setFromCamera(ndcVector, camera);
  const { origin, direction } = raycaster.ray;
  return { origin: [origin.x, origin.y, origin.z], direction: [direction.x, direction.y, direction.z] };
}

// bridge.get() → { camera, gl }；rect 每次实时读取（面板收起会改变画布尺寸）。
export function rayFromClient(bridge, clientX, clientY) {
  const api = bridge?.get?.();
  const camera = api?.camera;
  const element = api?.gl?.domElement;
  if (!camera || !element?.getBoundingClientRect) return null;
  const rect = element.getBoundingClientRect();
  if (!(rect.width > 0) || !(rect.height > 0)) return null;
  return rayFromCamera(camera, clientToNdc(clientX, clientY, rect));
}

export function groundHitFromClient(bridge, template, clientX, clientY, options) {
  const ray = rayFromClient(bridge, clientX, clientY);
  if (!ray) return null;
  return groundHitAlongRay(template, ray.origin, ray.direction, options);
}
