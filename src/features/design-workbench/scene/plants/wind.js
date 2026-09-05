// 风摆与法线弯曲：共享的 uTime 由一个 useFrame 推进（WindClock），applyWind 用 onBeforeCompile 往任意材质
// （标准材质与阴影用的深度材质都行）的顶点着色器注入：
//   - 顶点沿卡的局部 x / z 按 uv.y（底 0 → 顶 1）摆动，幅度是每材质的 uniform uWindAmp（米），
//     相位由实例在世界里的位置决定（同株同相、邻株错相）；实例缩放已除掉，摆幅不随卡大小变化；
//   - 法线朝实例属性 aBend（世界方向，InstancedCards 写入）混合 uBend，让一团朝外的叶卡有球体明暗。
//     弯曲在片元阶段做（BEND_NORMAL_FRAGMENT）：卡材质是双面的，three 的 normal_fragment_begin 会把背面的插值法线
//     乘 faceDirection 翻转，若在顶点阶段就把法线弯向 aBend，背面卡会被翻成朝株心、只剩环境光（阶段 2C 复审 V1：
//     同一棵树一半叶卡发黑）。所以顶点阶段只把视空间的弯向方向传成 varying vBend，片元阶段在翻转之后再朝 vBend 混合。
// customProgramCacheKey 固定为常量：不同幅度 / 弯曲强度只是 uniform 不同，共用同一个 program（预算 < 20 个）。

import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";

export const windUniforms = { uTime: { value: 0 } };
export const WIND_PROGRAM_KEY = "garden-wind-v1";

export const WIND_VERTEX_PARS = `
uniform float uTime;
uniform float uWindAmp;
uniform float uBend;
varying vec3 vBend;
#ifdef USE_INSTANCING
attribute vec3 aBend;
#endif
`;

export const BEND_FRAGMENT_PARS = `
uniform float uBend;
varying vec3 vBend;
`;

export const WIND_VERTEX_BODY = `
{
  #ifdef USE_INSTANCING
    vec3 windAnchor = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec3 windScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  #else
    vec3 windAnchor = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec3 windScale = vec3(1.0);
  #endif
  float windPhase = uTime * 1.4 + windAnchor.x * 0.9 + windAnchor.z * 0.7;
  float windSway = sin(windPhase) * 0.7 + sin(windPhase * 2.3 + windAnchor.y * 3.0) * 0.3;
  float windFlap = sin(windPhase * 1.7 + windAnchor.z * 1.3) * 0.6;
  float windWeight = uWindAmp * uv.y;
  transformed.x += windSway * windWeight / max(windScale.x, 1e-4);
  transformed.z += windFlap * windWeight / max(windScale.z, 1e-4);
  // 弯向：世界方向 aBend → 视空间，交给片元阶段（无实例 / 无弯向时为零向量，片元阶段跳过）
  vBend = vec3(0.0);
  #ifdef USE_INSTANCING
    if (uBend > 0.0 && dot(aBend, aBend) > 0.25) vBend = normalize((modelViewMatrix * vec4(aBend, 0.0)).xyz);
  #endif
}
`;

// 片元阶段：normal_fragment_begin 已把双面材质背面的法线乘 faceDirection 翻向观者，这时再朝 vBend 弯，
// 正反两面得到同样朝外的法线（正面 mix(N, D)、背面 mix(-N, D)），一团卡才有连续的球体明暗。
export const BEND_NORMAL_FRAGMENT = `
if (uBend > 0.0 && dot(vBend, vBend) > 0.25) {
  normal = normalize(mix(normal, normalize(vBend), uBend));
  nonPerturbedNormal = normal;
}
`;

// 往 three 传给 onBeforeCompile 的 shader 对象里打补丁（纯函数，wind.test 直接调用）
export function patchWindShader(shader, settings) {
  shader.uniforms.uTime = windUniforms.uTime;
  shader.uniforms.uWindAmp = settings.uniforms.uWindAmp;
  shader.uniforms.uBend = settings.uniforms.uBend;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${WIND_VERTEX_PARS}`)
    .replace("#include <begin_vertex>", `#include <begin_vertex>\n${WIND_VERTEX_BODY}`);
  // 深度材质没有 normal_fragment_begin：只注入风摆，不弯法线
  if (shader.fragmentShader.includes("#include <normal_fragment_begin>")) {
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${BEND_FRAGMENT_PARS}`)
      .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>\n${BEND_NORMAL_FRAGMENT}`);
  }
  return shader;
}

export function windSettings(material) {
  return material?.userData?.wind || null;
}

// amp：摆幅（米，0 = 不摆但仍走同一 program）；bend：法线弯向 aBend 的强度 0..1
export function applyWind(material, amp = 0.02, { bend = 0 } = {}) {
  const existing = windSettings(material);
  if (existing) {
    existing.uniforms.uWindAmp.value = amp;
    existing.uniforms.uBend.value = bend;
    existing.amp = amp;
    existing.bend = bend;
    return material;
  }
  const settings = { amp, bend, uniforms: { uWindAmp: { value: amp }, uBend: { value: bend } } };
  material.userData.wind = settings;
  material.onBeforeCompile = (shader) => {
    patchWindShader(shader, settings);
  };
  material.customProgramCacheKey = () => WIND_PROGRAM_KEY;
  material.needsUpdate = true;
  return material;
}

export function setWindAmplitude(material, amp) {
  const settings = windSettings(material);
  if (settings) {
    settings.amp = amp;
    settings.uniforms.uWindAmp.value = amp;
  }
}

// 时钟：可以挂多份（每个 PlantBodies 一份），但只有最早挂上的那份（writer）真正写 uTime，其余空转。
// writer 在挂 / 卸时更新（模块级引用），每帧只比较一次引用，不分配迭代器（阶段 2C 复审 perf-2c-08）。
const clocks = new Set();
let writer = null;

export function WindClock() {
  const token = useRef(null);
  if (!token.current) token.current = {};
  useEffect(() => {
    const current = token.current;
    clocks.add(current);
    if (!writer) writer = current;
    return () => {
      clocks.delete(current);
      if (writer === current) writer = clocks.values().next().value || null;
    };
  }, []);
  useFrame((state) => {
    if (writer !== token.current) return;
    windUniforms.uTime.value = state.clock.elapsedTime;
  });
  return null;
}

export function activeWindClocks() {
  return clocks.size;
}
