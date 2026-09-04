import * as THREE from "three";

import { cameraPresetsFor } from "../scene/cameras.jsx";

// 单测用的真实 three 相机（jsdom 里纯数学可跑）：
// orbit 预设的透视相机、正交俯视相机，以及世界点 → NDC / NDC → 客户端像素的换算。

export const VIEWPORT = { width: 1440, height: 900 };
export const CANVAS_RECT = { left: 0, top: 0, width: VIEWPORT.width, height: VIEWPORT.height };

export function orbitCamera(template, view = "orbit") {
  const preset = cameraPresetsFor(template)[view];
  const camera = new THREE.PerspectiveCamera(45, VIEWPORT.width / VIEWPORT.height, 0.1, 1000);
  camera.position.set(...preset.position);
  camera.lookAt(...preset.target);
  camera.updateMatrixWorld(true);
  return camera;
}

// 正交俯视：up=-Z 让屏幕上方=北，zoom 60 → 视野 24m × 15m，相机高度 60。
export function orthoTopCamera({ zoom = 60, height = 60 } = {}) {
  const camera = new THREE.OrthographicCamera(
    -VIEWPORT.width / 2,
    VIEWPORT.width / 2,
    VIEWPORT.height / 2,
    -VIEWPORT.height / 2,
    0.1,
    200
  );
  camera.zoom = zoom;
  camera.up.set(0, 0, -1);
  camera.position.set(0, height, 0);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

export function ndcOf(camera, [x, y, z]) {
  const projected = new THREE.Vector3(x, y, z).project(camera);
  return { x: projected.x, y: projected.y };
}

export function clientOf(camera, point, rect = CANVAS_RECT) {
  const ndc = ndcOf(camera, point);
  return {
    clientX: rect.left + ((ndc.x + 1) / 2) * rect.width,
    clientY: rect.top + ((1 - ndc.y) / 2) * rect.height
  };
}
