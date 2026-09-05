import * as THREE from "three";
import { describe, expect, test } from "vitest";

import { WIND_PROGRAM_KEY, activeWindClocks, applyWind, patchWindShader, setWindAmplitude, windSettings, windUniforms } from "./wind.js";

// three 传给 onBeforeCompile 的 shader 对象的最小模拟：标准材质（有 defaultnormal）与深度材质（没有）
function standardShader() {
  return {
    uniforms: {},
    vertexShader: "#include <common>\nvoid main() {\n#include <begin_vertex>\n#include <defaultnormal_vertex>\n#include <project_vertex>\n}",
    fragmentShader: "#include <common>\nvoid main() {\n#include <normal_fragment_begin>\n#include <lights_fragment_begin>\n}"
  };
}

function depthShader() {
  return { uniforms: {}, vertexShader: "#include <common>\nvoid main() {\n#include <begin_vertex>\n#include <project_vertex>\n}", fragmentShader: "" };
}

describe("wind.js：风摆与法线弯曲的材质补丁", () => {
  test("customProgramCacheKey 是常量：不同幅度 / 弯曲强度 / 材质类型共用同一个键（program 数 < 20 的前提）", () => {
    const a = applyWind(new THREE.MeshStandardMaterial(), 0.02, { bend: 0.65 });
    const b = applyWind(new THREE.MeshStandardMaterial(), 0.05, { bend: 0 });
    const depth = applyWind(new THREE.MeshDepthMaterial(), 0.02);
    const still = applyWind(new THREE.MeshStandardMaterial(), 0);
    expect(a.customProgramCacheKey()).toBe(WIND_PROGRAM_KEY);
    expect(b.customProgramCacheKey()).toBe(WIND_PROGRAM_KEY);
    expect(depth.customProgramCacheKey()).toBe(WIND_PROGRAM_KEY);
    expect(still.customProgramCacheKey()).toBe(WIND_PROGRAM_KEY);
    setWindAmplitude(a, 0.1);
    expect(a.customProgramCacheKey()).toBe(WIND_PROGRAM_KEY);
    expect(typeof a.onBeforeCompile).toBe("function");
  });

  test("补丁注入 uTime / uWindAmp / uBend 与顶点偏移；uTime 与共享 uniform 是同一个对象", () => {
    const material = applyWind(new THREE.MeshStandardMaterial(), 0.03, { bend: 0.5 });
    const shader = standardShader();
    material.onBeforeCompile(shader);
    expect(shader.uniforms.uTime).toBe(windUniforms.uTime);
    expect(shader.uniforms.uWindAmp.value).toBe(0.03);
    expect(shader.uniforms.uBend.value).toBe(0.5);
    expect(shader.vertexShader).toContain("uniform float uTime;");
    expect(shader.vertexShader).toContain("uniform float uWindAmp;");
    expect(shader.vertexShader).toContain("attribute vec3 aBend;");
    expect(shader.vertexShader).toContain("transformed.x +=");
    expect(shader.vertexShader).toContain("transformed.z +=");
    expect(shader.vertexShader).toContain("vBend = normalize((modelViewMatrix * vec4(aBend, 0.0)).xyz)");
    // 注入点都保留在原 include 之后
    expect(shader.vertexShader.indexOf("#include <begin_vertex>")).toBeLessThan(shader.vertexShader.indexOf("transformed.x +="));
    expect(shader.vertexShader.indexOf("#include <begin_vertex>")).toBeLessThan(shader.vertexShader.indexOf("vBend = "));
    expect(shader.vertexShader).toContain("#include <defaultnormal_vertex>");
  });

  test("法线弯曲在片元阶段、faceDirection 翻转之后做：顶点阶段不碰 transformedNormal，双面卡正反面同向朝外", () => {
    const material = applyWind(new THREE.MeshStandardMaterial(), 0.02, { bend: 0.65 });
    const shader = standardShader();
    material.onBeforeCompile(shader);
    // 顶点阶段只传 varying，不再把 transformedNormal 弯向 aBend（否则背面被 normal_fragment_begin 翻成朝内、发黑）
    expect(shader.vertexShader).not.toContain("transformedNormal = normalize(mix(");
    expect(shader.vertexShader).toContain("varying vec3 vBend;");
    // 片元阶段：uBend / vBend 声明在 common 之后，弯曲注入在 normal_fragment_begin（含 normal *= faceDirection）之后
    expect(shader.fragmentShader).toContain("uniform float uBend;");
    expect(shader.fragmentShader).toContain("varying vec3 vBend;");
    expect(shader.fragmentShader).toContain("normal = normalize(mix(normal, normalize(vBend), uBend));");
    expect(shader.fragmentShader).toContain("nonPerturbedNormal = normal;");
    const begin = shader.fragmentShader.indexOf("#include <normal_fragment_begin>");
    const bend = shader.fragmentShader.indexOf("normal = normalize(mix(normal, normalize(vBend), uBend));");
    expect(begin).toBeGreaterThanOrEqual(0);
    expect(bend).toBeGreaterThan(begin);
    expect(bend).toBeLessThan(shader.fragmentShader.indexOf("#include <lights_fragment_begin>"));
    expect(shader.fragmentShader.indexOf("#include <common>")).toBeLessThan(shader.fragmentShader.indexOf("uniform float uBend;"));
  });

  test("深度材质没有 defaultnormal_vertex：只注入风摆，不报错", () => {
    const material = applyWind(new THREE.MeshDepthMaterial(), 0.02);
    const shader = depthShader();
    expect(() => material.onBeforeCompile(shader)).not.toThrow();
    expect(shader.vertexShader).toContain("transformed.x +=");
    expect(shader.vertexShader).not.toContain("transformedNormal");
    expect(shader.fragmentShader).not.toContain("vBend");
    expect(shader.uniforms.uTime).toBe(windUniforms.uTime);
  });

  test("重复 applyWind 只更新同一份设置（uniform 对象不换），setWindAmplitude 改到 uniform 上", () => {
    const material = new THREE.MeshStandardMaterial();
    applyWind(material, 0.02, { bend: 0.3 });
    const settings = windSettings(material);
    const hook = material.onBeforeCompile;
    applyWind(material, 0.04, { bend: 0.6 });
    expect(windSettings(material)).toBe(settings);
    expect(material.onBeforeCompile).toBe(hook);
    expect(settings.uniforms.uWindAmp.value).toBe(0.04);
    expect(settings.uniforms.uBend.value).toBe(0.6);
    setWindAmplitude(material, 0.01);
    expect(settings.amp).toBe(0.01);
    expect(settings.uniforms.uWindAmp.value).toBe(0.01);
    expect(windSettings(null)).toBeNull();
    expect(windSettings(new THREE.MeshStandardMaterial())).toBeNull();
    expect(() => setWindAmplitude(new THREE.MeshStandardMaterial(), 0.5)).not.toThrow();
  });

  test("patchWindShader 是纯函数：同一输入两次结果一致", () => {
    const settings = { uniforms: { uWindAmp: { value: 0.02 }, uBend: { value: 0.4 } } };
    const first = patchWindShader(standardShader(), settings).vertexShader;
    const second = patchWindShader(standardShader(), settings).vertexShader;
    expect(first).toBe(second);
    expect(activeWindClocks()).toBe(0);
  });
});
