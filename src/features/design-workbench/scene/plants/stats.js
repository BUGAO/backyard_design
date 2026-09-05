// 植物渲染统计：活着的实例化部件登记表 + 贴图缓存字节数 + 渲染器 program 数。
// window.__garden.stats()（sceneApi.js）返回 { instances, parts, textures: { count, bytes }, programs }，
// 供 model-fidelity 脚本核对预算（默认设计 draw call ≤ 300、贴图 ≤ 64 MiB、program < 20、无叠影）。

import { textureStats } from "../../foliage.js";

const live = new Set();

export function registerPart(mesh) {
  live.add(mesh);
  return () => {
    live.delete(mesh);
  };
}

export function livePartCount() {
  return live.size;
}

export function plantStats(gl) {
  let instances = 0;
  for (const mesh of live) instances += mesh.count || 0;
  return {
    instances,
    parts: live.size,
    textures: textureStats(),
    programs: Array.isArray(gl?.info?.programs) ? gl.info.programs.length : 0
  };
}
