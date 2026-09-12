import * as THREE from "three";
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  ANTI_TILING,
  GROUND_BUMP_SCALE,
  GROUND_COLORS,
  GROUND_KINDS,
  GROUND_PAINTERS,
  GROUND_PROGRAM_KEY,
  GROUND_ROUGHNESS,
  GROUND_TEXTURE_SIZE,
  GROUND_TILE_METRES,
  antiTilingMapFragment,
  applyGroundShader,
  getGroundMaterial,
  getGroundTextures,
  heightRoughnessPixels,
  mixColor,
  paintGround,
  patchGroundShader,
  resetGroundMaterials,
  shade
} from "./ground.js";

// 假 Canvas 2D 上下文：记录每次方法调用与属性赋值（画笔是纯函数，同一输入必须产生同一序列）。
function createRecorder() {
  const log = [];
  const state = {};
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key === "log") return log;
      if (key in target) return target[key];
      return (...args) => {
        log.push([String(key), args.map((arg) => (typeof arg === "number" ? Number(arg.toFixed(4)) : arg))]);
      };
    },
    set(target, key, value) {
      target[key] = value;
      log.push([`set:${String(key)}`, [value]]);
      return true;
    }
  });
  return ctx;
}

afterEach(() => {
  vi.restoreAllMocks();
  resetGroundMaterials();
});

describe("地面种类与颜色", () => {
  test("五种地面各有底色、粗糙度、凹凸强度与米制贴图尺寸；床土沿用旧平涂色，草坪 / 台地面在阶段 3 压深", () => {
    expect(GROUND_KINDS).toEqual(["lawn", "soil", "mulch", "terrace", "gravel"]);
    for (const table of [GROUND_COLORS, GROUND_ROUGHNESS, GROUND_BUMP_SCALE, GROUND_TILE_METRES]) {
      expect(Object.keys(table)).toEqual(GROUND_KINDS);
    }
    expect(GROUND_COLORS.lawn).toBe("#78984d");
    expect(GROUND_COLORS.soil).toBe("#8a6f4d");
    expect(GROUND_COLORS.terrace).toBe("#8aa25c");
    expect(GROUND_TEXTURE_SIZE).toBe(512);
    for (const kind of GROUND_KINDS) {
      expect(GROUND_TILE_METRES[kind]).toBeGreaterThan(0);
      expect(GROUND_BUMP_SCALE[kind]).toBeGreaterThan(0);
      expect(GROUND_ROUGHNESS[kind]).toBeLessThanOrEqual(1);
    }
  });

  test("shade / mixColor：按比例明暗、按比例混合，越界钳到 0..255", () => {
    expect(shade("#808080", 0.5)).toBe("#404040");
    expect(shade("#808080", 4)).toBe("#ffffff");
    expect(shade("#abc", 1)).toBe("#aabbcc");
    expect(mixColor("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mixColor("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mixColor("#000000", "#ffffff", 2)).toBe("#ffffff");
    expect(shade("nope", 1)).toBe("#888888");
  });
});

describe("画笔（纯函数）", () => {
  test("每种画笔先铺满整张贴图，再画细节；同一种类两次调用得到同一调用序列，不同种类序列不同", () => {
    const logs = {};
    for (const kind of GROUND_KINDS) {
      const first = createRecorder();
      const second = createRecorder();
      paintGround(kind, first, 64);
      paintGround(kind, second, 64);
      expect(first.log.length).toBeGreaterThan(100);
      expect(first.log).toEqual(second.log);
      const fill = first.log.find(([name]) => name === "fillRect");
      expect(fill).toEqual(["fillRect", [0, 0, 64, 64]]);
      // 结束时 globalAlpha 归 1，下一位画笔不受影响
      expect(first.globalAlpha).toBe(1);
      logs[kind] = JSON.stringify(first.log);
    }
    const distinct = new Set(Object.values(logs));
    expect(distinct.size).toBe(GROUND_KINDS.length);
    expect(Object.keys(GROUND_PAINTERS)).toEqual(GROUND_KINDS);
  });

  test("未知种类按草坪画；只用 fillStyle / strokeStyle 里的 6 位十六进制色", () => {
    const lawn = createRecorder();
    const unknown = createRecorder();
    paintGround("lawn", lawn, 32);
    paintGround("nope", unknown, 32);
    expect(unknown.log).toEqual(lawn.log);
    const colors = lawn.log.filter(([name]) => name === "set:fillStyle" || name === "set:strokeStyle").map(([, [value]]) => value);
    expect(colors.length).toBeGreaterThan(10);
    for (const color of colors) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });

  test("贴图边缘的笔触补画到对侧（无缝平铺）：存在坐标落在 [0,size) 之外的圆点", () => {
    const recorder = createRecorder();
    paintGround("gravel", recorder, 64);
    const arcs = recorder.log.filter(([name]) => name === "arc");
    const outside = arcs.filter(([, [x, y]]) => x < 0 || y < 0 || x >= 64 || y >= 64);
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.length).toBeLessThan(arcs.length);
  });
});

describe("凹凸 / 粗糙度派生", () => {
  test("R = 明度按范围拉伸到 0..255，G = 种类粗糙度（亮处略光滑），A = 255", () => {
    const rgba = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 128, 128, 128, 255]);
    const out = heightRoughnessPixels(rgba, 0.9);
    expect(Array.from(out.slice(0, 4))).toEqual([0, Math.round(0.9 * 1.06 * 255), 0, 255]);
    expect(Array.from(out.slice(4, 8))).toEqual([255, Math.round(0.9 * 0.94 * 255), 0, 255]);
    expect(out[8]).toBe(Math.round((128 / 255) * 255));
    expect(out[11]).toBe(255);
    expect(out).toHaveLength(rgba.length);
  });

  test("全同色贴图不除零：高度全 0，粗糙度不超过 1", () => {
    const flat = new Uint8ClampedArray([10, 10, 10, 255, 10, 10, 10, 255]);
    const out = heightRoughnessPixels(flat, 1);
    expect(out[0]).toBe(0);
    expect(out[4]).toBe(0);
    expect(out[1]).toBe(255);
  });
});

describe("着色器补丁", () => {
  const fakeShader = () => ({
    uniforms: {},
    vertexShader: "#define STANDARD\nvoid main() {\n#include <begin_vertex>\n#include <worldpos_vertex>\n#include <shadowmap_vertex>\n}",
    fragmentShader: "void main() {\n#include <map_fragment>\n#include <roughnessmap_fragment>\n}"
  });

  test("patchGroundShader：每米重复进 uniform，顶点里按世界坐标覆盖 map / bump / roughness 的 UV，片元二次采样混合", () => {
    const shader = patchGroundShader(fakeShader(), 2.5);
    expect(shader.uniforms.uGroundRepeat).toEqual({ value: 2.5 });
    expect(shader.vertexShader.startsWith("uniform float uGroundRepeat;")).toBe(true);
    expect(shader.vertexShader).toContain("#include <worldpos_vertex>");
    expect(shader.vertexShader.indexOf("vMapUv = gardenGroundUv")).toBeGreaterThan(shader.vertexShader.indexOf("#include <worldpos_vertex>"));
    expect(shader.vertexShader.indexOf("vMapUv = gardenGroundUv")).toBeLessThan(shader.vertexShader.indexOf("#include <shadowmap_vertex>"));
    expect(shader.vertexShader).toContain("vBumpMapUv = gardenGroundUv");
    expect(shader.vertexShader).toContain("vRoughnessMapUv = gardenGroundUv");
    expect(shader.vertexShader).toContain("gardenGroundWorld.xz");
    expect(shader.fragmentShader).not.toContain("#include <map_fragment>");
    expect(shader.fragmentShader).toContain("#include <roughnessmap_fragment>");
    expect(shader.fragmentShader.match(/texture2D\( map,/g)).toHaveLength(2);
    expect(shader.fragmentShader).toContain("diffuseColor *= sampledDiffuseColor");
  });

  test("antiTilingMapFragment：37° 旋转、0.53 缩放、0.5 混合写成 GLSL 浮点字面量", () => {
    const fragment = antiTilingMapFragment(ANTI_TILING);
    expect(fragment).toContain("mat2( 0.7986, 0.6018, -0.6018, 0.7986 )");
    expect(fragment).toContain("* 0.5300 +");
    expect(fragment).toContain(", 0.5000 )");
    expect(antiTilingMapFragment({ angleDeg: 0, scale: 1, mix: 0 })).toContain("mat2( 1.0000, 0.0000, -0.0000, 1.0000 )");
  });

  test("applyGroundShader：材质的 program 缓存键固定，onBeforeCompile 按 1/tileM 设重复", () => {
    const material = applyGroundShader(new THREE.MeshStandardMaterial(), 0.5);
    expect(material.customProgramCacheKey()).toBe(GROUND_PROGRAM_KEY);
    const shader = fakeShader();
    material.onBeforeCompile(shader);
    expect(shader.uniforms.uGroundRepeat.value).toBe(2);
    const other = applyGroundShader(new THREE.MeshStandardMaterial(), 0);
    const otherShader = fakeShader();
    other.onBeforeCompile(otherShader);
    expect(otherShader.uniforms.uGroundRepeat.value).toBe(100);
    expect(other.customProgramCacheKey()).toBe(material.customProgramCacheKey());
  });
});

describe("材质缓存", () => {
  test("没有 Canvas 2D 时退回纯色材质（无贴图、按种类粗糙度），同种同重复共用一个对象，未知种类按草坪", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => null);
    expect(getGroundTextures("lawn")).toBeNull();
    const lawn = getGroundMaterial("lawn");
    expect(lawn.map).toBeNull();
    expect(lawn.bumpMap).toBeNull();
    expect(lawn.roughnessMap).toBeNull();
    expect(lawn.color.getHexString()).toBe(GROUND_COLORS.lawn.slice(1));
    expect(lawn.roughness).toBe(GROUND_ROUGHNESS.lawn);
    expect(lawn.metalness).toBe(0);
    expect(getGroundMaterial("lawn")).toBe(lawn);
    expect(getGroundMaterial("nope")).toBe(lawn);
    expect(getGroundMaterial("lawn", { repeatM: GROUND_TILE_METRES.lawn })).toBe(lawn);
    const soil = getGroundMaterial("soil");
    expect(soil).not.toBe(lawn);
    expect(soil.color.getHexString()).toBe("8a6f4d");
    // 每米重复不同 → 不同材质对象；非法 repeatM 按默认
    expect(getGroundMaterial("lawn", { repeatM: 2 })).not.toBe(lawn);
    expect(getGroundMaterial("lawn", { repeatM: -1 })).toBe(lawn);
    expect(getGroundMaterial("lawn", { repeatM: NaN })).toBe(lawn);
    // 纯色材质不挂着色器补丁（没有贴图可采样）
    expect(lawn.customProgramCacheKey()).not.toBe(GROUND_PROGRAM_KEY);
    resetGroundMaterials();
    expect(getGroundMaterial("lawn")).not.toBe(lawn);
  });

  test("有 Canvas 2D 时：颜色贴图 sRGB 且四向重复，凹凸 / 粗糙度共用一张派生贴图，材质挂着色器补丁", () => {
    const image = { data: new Uint8ClampedArray(GROUND_TEXTURE_SIZE * GROUND_TEXTURE_SIZE * 4) };
    const fakeContext = () =>
      new Proxy(
        {
          getImageData: () => image,
          createImageData: () => ({ data: new Uint8ClampedArray(image.data.length) }),
          putImageData: () => {}
        },
        { get: (target, key) => (key in target ? target[key] : () => {}), set: () => true }
      );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(fakeContext);
    const textures = getGroundTextures("soil");
    expect(textures.map).toBeInstanceOf(THREE.CanvasTexture);
    expect(textures.map.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(textures.map.wrapS).toBe(THREE.RepeatWrapping);
    expect(textures.map.wrapT).toBe(THREE.RepeatWrapping);
    expect(textures.dataMap).toBeInstanceOf(THREE.CanvasTexture);
    expect(textures.dataMap.colorSpace).toBe(THREE.NoColorSpace);
    expect(getGroundTextures("soil")).toBe(textures);
    const material = getGroundMaterial("soil", { repeatM: 0.8 });
    expect(material.map).toBe(textures.map);
    expect(material.bumpMap).toBe(textures.dataMap);
    expect(material.roughnessMap).toBe(textures.dataMap);
    expect(material.roughness).toBe(1);
    expect(material.bumpScale).toBe(GROUND_BUMP_SCALE.soil);
    expect(material.color.getHexString()).toBe("ffffff");
    expect(material.customProgramCacheKey()).toBe(GROUND_PROGRAM_KEY);
    const shader = { uniforms: {}, vertexShader: "#include <worldpos_vertex>", fragmentShader: "#include <map_fragment>" };
    material.onBeforeCompile(shader);
    expect(shader.uniforms.uGroundRepeat.value).toBeCloseTo(1.25);
    // 同种类不同重复：共用贴图，只多一个材质对象
    const other = getGroundMaterial("soil", { repeatM: 1.6 });
    expect(other).not.toBe(material);
    expect(other.map).toBe(textures.map);
  });
});
