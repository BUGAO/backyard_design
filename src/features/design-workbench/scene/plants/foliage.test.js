import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  CARD_ALPHA_TEST,
  TEXTURE_BYTES,
  TEXTURE_LIMIT,
  cacheSizes,
  getCardDepthMaterial,
  getCardMaterial,
  getCardTexture,
  getSolidMaterial,
  luminanceOf,
  pruneTextures,
  releaseMaterial,
  resetFoliageCache,
  retainMaterial,
  shadeColor,
  textureKey,
  textureStats
} from "../../foliage.js";
import { createRecordingContext } from "./painters/ctx.testkit.js";
import { PAINTERS } from "./painters/index.js";

// jsdom 没有 Canvas 2D：这里把 getContext 换成记录型上下文（有画布）或 null（无画布）两种环境
function withCanvas() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => createRecordingContext());
}

function withoutCanvas() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => null);
}

describe("foliage.js：贴图 / 材质缓存", () => {
  beforeEach(() => resetFoliageCache());
  afterEach(() => {
    vi.restoreAllMocks();
    resetFoliageCache();
  });

  test("贴图键：颜色小写归一，物种只在画笔标记 bySpecies 时进入键", () => {
    expect(textureKey("ovate", "#4F7344", "rose")).toBe(textureKey("ovate", "#4f7344", "hydrangea"));
    expect(textureKey("ovate", "#4f7344")).not.toBe(textureKey("ovate", "#4f7345"));
    expect(textureKey("ovate", "not-a-colour")).toBe(textureKey("ovate", "#4f7344"));
    const painter = Object.assign(() => {}, { bySpecies: true });
    PAINTERS["__by-species"] = painter;
    try {
      expect(textureKey("__by-species", "#4f7344", "rose")).not.toBe(textureKey("__by-species", "#4f7344", "hydrangea"));
      expect(textureKey("__by-species", "#4f7344", "rose")).toContain("rose");
    } finally {
      delete PAINTERS["__by-species"];
    }
  });

  test("有画布：卡材质带 CanvasTexture、alpha 裁剪、双面、白底（明暗靠 instanceColor）、风摆设置；同键同实例", () => {
    withCanvas();
    const material = getCardMaterial("mophead", "#7fa8d6", { species: "hydrangea", wind: 0.02, bend: 0.35 });
    expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(material.map).toBeInstanceOf(THREE.CanvasTexture);
    expect(material.map.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(material.alphaTest).toBe(CARD_ALPHA_TEST);
    expect(material.side).toBe(THREE.DoubleSide);
    expect(material.color.getHexString()).toBe("ffffff");
    expect(material.userData.wind).toMatchObject({ amp: 0.02, bend: 0.35 });
    expect(getCardMaterial("mophead", "#7FA8D6", { species: "hydrangea", wind: 0.02, bend: 0.35 })).toBe(material);
    // 不同风摆 → 不同材质，同一张贴图
    const still = getCardMaterial("mophead", "#7fa8d6", { species: "hydrangea", wind: 0, bend: 0 });
    expect(still).not.toBe(material);
    expect(still.map).toBe(material.map);
    // 深度材质：同贴图、同 alpha 裁剪、同风摆、不弯法线
    const depth = getCardDepthMaterial("mophead", "#7fa8d6", { species: "hydrangea", wind: 0.02 });
    expect(depth).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(depth.map).toBe(material.map);
    expect(depth.alphaTest).toBe(CARD_ALPHA_TEST);
    expect(depth.depthPacking).toBe(THREE.RGBADepthPacking);
    expect(depth.userData.wind).toMatchObject({ amp: 0.02, bend: 0 });
    expect(depth.customProgramCacheKey()).toBe(material.customProgramCacheKey());
    expect(textureStats()).toEqual({ count: 1, bytes: TEXTURE_BYTES });
    expect(cacheSizes()).toMatchObject({ textures: 1, materials: 2, depthMaterials: 1 });
    expect(getCardTexture("mophead", "#7fa8d6", { species: "hydrangea" })).toBe(material.map);
  });

  test("没有 Canvas 2D：材质退回纯色、不计贴图字节，深度材质不做 alpha 裁剪", () => {
    withoutCanvas();
    const material = getCardMaterial("broad-serrate", "#4f7344", { wind: 0.02 });
    expect(material.map).toBeNull();
    expect(material.color.getHexString()).toBe("4f7344");
    const depth = getCardDepthMaterial("broad-serrate", "#4f7344", { wind: 0.02 });
    expect(depth.map).toBeNull();
    expect(depth.alphaTest).toBe(0);
    expect(textureStats()).toEqual({ count: 0, bytes: 0 });
    expect(getCardTexture("broad-serrate", "#4f7344")).toBeNull();
  });

  test("贴图缓存上限：超出时淘汰最早且没有活引用的贴图，活着的部件保住自己的贴图", () => {
    withCanvas();
    const keep = getCardMaterial("ovate", "#000001", { wind: 0.02 });
    retainMaterial(keep);
    retainMaterial(getCardDepthMaterial("ovate", "#000001", { wind: 0.02 }));
    for (let index = 2; index < TEXTURE_LIMIT + 8; index += 1) {
      getCardMaterial("ovate", `#${index.toString(16).padStart(6, "0")}`, { wind: 0.02 });
    }
    expect(cacheSizes().textures).toBeLessThanOrEqual(TEXTURE_LIMIT);
    expect(getCardMaterial("ovate", "#000001", { wind: 0.02 })).toBe(keep);
    // 最早创建的第二张（无引用）已被淘汰：再取会是新材质
    expect(getCardTexture("ovate", "#000002").userData.key).toBe(textureKey("ovate", "#000002"));
    releaseMaterial(keep);
    releaseMaterial(getCardDepthMaterial("ovate", "#000001", { wind: 0.02 }));
    expect(pruneTextures(1)).toBeGreaterThan(0);
    expect(cacheSizes().textures).toBe(1);
    expect(getCardMaterial("ovate", "#000001", { wind: 0.02 })).not.toBe(keep);
    expect(pruneTextures()).toBe(0);
    expect(() => releaseMaterial(null)).not.toThrow();
  });

  test("纯色材质按颜色 × 粗糙度缓存；调色工具保留给平面符号 / 表面材质用", () => {
    const bark = getSolidMaterial("#5B3A26", { roughness: 0.95 });
    expect(bark).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(bark.color.getHexString()).toBe("5b3a26");
    expect(bark.roughness).toBe(0.95);
    expect(getSolidMaterial("#5b3a26", { roughness: 0.95 })).toBe(bark);
    expect(getSolidMaterial("#5b3a26", { roughness: 0.9 })).not.toBe(bark);
    expect(shadeColor("#808080", 0.5)).toBe("#404040");
    expect(shadeColor("#fff", 0.5)).toBe("#808080");
    expect(luminanceOf("#ffffff")).toBeCloseTo(1, 6);
    expect(luminanceOf("zzz")).toBeCloseTo(luminanceOf("#888888"), 9);
  });

  test("resetFoliageCache 清空全部缓存", () => {
    withCanvas();
    getCardMaterial("ovate", "#4f7344");
    getCardDepthMaterial("ovate", "#4f7344");
    getSolidMaterial("#5b3a26");
    resetFoliageCache();
    expect(cacheSizes()).toEqual({ textures: 0, materials: 0, depthMaterials: 0, solids: 0, live: 0 });
  });
});
