import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  CARD_ALPHA_TEST,
  CARD_TEXTURE_SIZE,
  DEFAULT_CARD_TEXTURE_SIZE,
  TEXTURE_BYTES,
  TEXTURE_BYTE_BUDGET,
  TEXTURE_LIMIT,
  cacheSizes,
  drawTextureOverride,
  getCardDepthMaterial,
  getCardMaterial,
  getCardTexture,
  getSolidMaterial,
  issueMaterial,
  issuedMaterialCount,
  luminanceOf,
  parseTextureOverrideName,
  pruneTextures,
  releaseMaterial,
  resetFoliageCache,
  retainMaterial,
  settleIssuedMaterials,
  shadeColor,
  textureBudget,
  textureBytesFor,
  textureKey,
  textureOverrideFor,
  textureOverrideTable,
  textureSizeFor,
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

  test("同一次渲染里装进网格的材质（issueMaterial）在 retain 之前不会被淘汰：一口气建 TEXTURE_LIMIT+6 张贴图，一张都不 dispose", () => {
    withCanvas();
    const disposed = new Set();
    const materials = [];
    for (let index = 1; index <= TEXTURE_LIMIT + 6; index += 1) {
      const color = `#${index.toString(16).padStart(6, "0")}`;
      const material = getCardMaterial("ovate", color, { wind: 0.02 });
      const depth = getCardDepthMaterial("ovate", color, { wind: 0.02 });
      material.addEventListener("dispose", () => disposed.add(material));
      depth.addEventListener("dispose", () => disposed.add(depth));
      // InstancedCards 的 useMemo：创建网格时登记
      issueMaterial(material);
      issueMaterial(depth);
      materials.push([material, depth]);
    }
    expect(disposed.size).toBe(0);
    expect(cacheSizes().textures).toBe(TEXTURE_LIMIT + 6);
    expect(issuedMaterialCount()).toBe((TEXTURE_LIMIT + 6) * 2);
    for (const [material, depth] of materials) {
      expect(getCardMaterial("ovate", material.userData.textureKey.split(":")[1], { wind: 0.02 })).toBe(material);
      expect(depth.map).toBe(material.map);
    }
    // layout effect：retain 后清掉待定集 → 活贴图仍不可淘汰，数量如实超出上限（stats 不少算）
    for (const [material, depth] of materials) {
      retainMaterial(material);
      retainMaterial(depth);
    }
    settleIssuedMaterials();
    expect(issuedMaterialCount()).toBe(0);
    expect(pruneTextures()).toBe(0);
    const budget = textureBudget();
    expect(budget.liveCount).toBe(TEXTURE_LIMIT + 6);
    expect(budget.overLimit).toBe(true);
    expect(budget.count).toBe(TEXTURE_LIMIT + 6);
    expect(budget.overBudget).toBe(budget.bytes > TEXTURE_BYTE_BUDGET);
    expect(disposed.size).toBe(0);
    // 释放到零：立刻淘汰到上限（换色拖拽的中间贴图不用等下一次新建贴图）
    for (const [material, depth] of materials) {
      releaseMaterial(material);
      releaseMaterial(depth);
    }
    expect(cacheSizes().textures).toBeLessThanOrEqual(TEXTURE_LIMIT);
    expect(disposed.size).toBeGreaterThan(0);
    expect(textureBudget().liveCount).toBe(0);
    // 未 retain 也未登记的贴图照常可淘汰
    resetFoliageCache();
    withCanvas();
    for (let index = 1; index <= TEXTURE_LIMIT + 3; index += 1) getCardMaterial("ovate", `#${index.toString(16).padStart(6, "0")}`);
    expect(cacheSizes().textures).toBe(TEXTURE_LIMIT);
  });

  test("贴图边长按画笔：默认 256px，标了 textureSize 的画笔 512px；字节数按边长计", () => {
    expect(DEFAULT_CARD_TEXTURE_SIZE).toBe(256);
    expect(CARD_TEXTURE_SIZE).toBe(512);
    expect(textureBytesFor(512)).toBe(TEXTURE_BYTES);
    expect(textureSizeFor("ovate")).toBe(DEFAULT_CARD_TEXTURE_SIZE);
    expect(textureSizeFor("mophead")).toBe(CARD_TEXTURE_SIZE);
    expect(textureSizeFor("blade")).toBe(CARD_TEXTURE_SIZE);
    expect(textureSizeFor("canopy-top")).toBe(DEFAULT_CARD_TEXTURE_SIZE);
    expect(textureSizeFor("no-such-painter")).toBe(DEFAULT_CARD_TEXTURE_SIZE);
    for (const [key, painter] of Object.entries(PAINTERS)) {
      if (painter.textureSize !== undefined) expect([256, 512], key).toContain(painter.textureSize);
    }
    withCanvas();
    const small = getCardTexture("ovate", "#4f7344");
    const large = getCardTexture("mophead", "#7fa8d6");
    expect(small.image.width).toBe(256);
    expect(large.image.width).toBe(512);
    expect(textureStats()).toEqual({ count: 2, bytes: textureBytesFor(256) + textureBytesFor(512) });
    // 512px 的画笔不超过 20 个键：46 种同场（叶 + 花 ≈ 80 张）也在 64 MiB 预算内
    const large512 = Object.values(PAINTERS).filter((painter) => painter.textureSize === 512).length;
    expect(large512).toBeLessThanOrEqual(20);
  });

  test("resetFoliageCache 清空全部缓存", () => {
    withCanvas();
    getCardMaterial("ovate", "#4f7344");
    getCardDepthMaterial("ovate", "#4f7344");
    getSolidMaterial("#5b3a26");
    resetFoliageCache();
    expect(cacheSizes()).toEqual({ textures: 0, materials: 0, depthMaterials: 0, solids: 0, live: 0 });
    expect(issuedMaterialCount()).toBe(0);
  });
});

describe("foliage.js：贴图覆盖目录（阶段 3）", () => {
  test("文件名解析：<painter>.png / <painter>.tint.png，其它忽略；覆盖表按画笔键索引", () => {
    expect(parseTextureOverrideName("../../assets/plants/textures/peony-bomb.png")).toEqual({ painter: "peony-bomb", tint: false });
    expect(parseTextureOverrideName("cup-large.tint.png")).toEqual({ painter: "cup-large", tint: true });
    expect(parseTextureOverrideName("README.md")).toBeNull();
    expect(parseTextureOverrideName("peony-bomb.raw.jpg")).toBeNull();
    expect(parseTextureOverrideName("Peony.png")).toBeNull();
    const table = textureOverrideTable({
      "../../assets/plants/textures/mophead.png": "/assets/mophead-abc.png",
      "../../assets/plants/textures/cup-large.tint.png": "/assets/cup-large-def.png",
      "../../assets/plants/textures/notes.txt": "/assets/notes.txt"
    });
    expect(table).toEqual({ mophead: { url: "/assets/mophead-abc.png", tint: false }, "cup-large": { url: "/assets/cup-large-def.png", tint: true } });
    // 仓库里的覆盖目录默认为空：任何画笔都没有覆盖，程序化画笔照常
    expect(textureOverrideFor("mophead")).toBeNull();
  });

  test("drawTextureOverride：原样铺满整张卡；tint 时乘以选色再用 destination-in 恢复 alpha", () => {
    const calls = [];
    const ctx = {
      globalCompositeOperation: "source-over",
      fillStyle: "",
      clearRect: (...args) => calls.push(["clearRect", ...args]),
      drawImage: (image, ...args) => calls.push(["drawImage", image.id, ...args]),
      fillRect: (...args) => calls.push(["fillRect", ctx.globalCompositeOperation, ctx.fillStyle, ...args])
    };
    const image = { id: "img" };
    drawTextureOverride(ctx, image, 256);
    expect(calls).toEqual([["clearRect", 0, 0, 256, 256], ["drawImage", "img", 0, 0, 256, 256]]);
    expect(ctx.globalCompositeOperation).toBe("source-over");

    calls.length = 0;
    const ops = [];
    ctx.drawImage = (image, ...args) => {
      ops.push(ctx.globalCompositeOperation);
      calls.push(["drawImage", image.id, ...args]);
    };
    drawTextureOverride(ctx, image, 128, { tint: true, color: "#d96f85" });
    expect(calls.map((call) => call[0])).toEqual(["clearRect", "drawImage", "fillRect", "drawImage"]);
    expect(calls[2]).toEqual(["fillRect", "multiply", "#d96f85", 0, 0, 128, 128]);
    expect(ops).toEqual(["source-over", "destination-in"]);
    expect(ctx.globalCompositeOperation).toBe("source-over");
  });
});
