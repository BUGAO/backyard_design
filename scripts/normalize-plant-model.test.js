import { describe, expect, test } from "vitest";

import {
  MIME_BY_EXTENSION,
  gltfBounds,
  gltfTriangles,
  manifestSnippet,
  packGltf,
  parseArgs,
  pruneUnusedResources,
  readGlb,
  replaceBaseColorImage,
  stripMaterialMaps,
  variantBounds
} from "./normalize-plant-model.mjs";

// 两个根节点、一份材质带底色 / 法线 / 金属粗糙三张外部贴图的最小 glTF（几何 3 顶点 + 3 索引）
function sampleGltf() {
  const positions = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
  const bin = Buffer.concat([positions, Buffer.from([0, 0, 1, 0, 2, 0])]);
  const gltf = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [
      { mesh: 0, name: "clump_a" },
      { mesh: 0, name: "clump_b", translation: [2, 0, 0], scale: [2, 2, 2] }
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [
      {
        name: "leaf",
        alphaMode: "MASK",
        doubleSided: true,
        normalTexture: { index: 1 },
        occlusionTexture: { index: 2 },
        pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2 }, metallicFactor: 0.3 }
      }
    ],
    textures: [
      { sampler: 0, source: 0 },
      { sampler: 0, source: 1 },
      { sampler: 0, source: 2 }
    ],
    samplers: [{ magFilter: 9729 }],
    images: [{ uri: "textures/diff.jpg" }, { uri: "textures/nor.jpg" }, { uri: "textures/arm.jpg" }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" }
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 }
    ],
    buffers: [{ byteLength: 42, uri: "leaf.bin" }]
  };
  const resources = {
    "leaf.bin": bin,
    "textures/diff.jpg": Buffer.from("DIFFUSE-JPEG-BYTES"),
    "textures/nor.jpg": Buffer.from("NORMAL-JPEG-BYTES!!"),
    "textures/arm.jpg": Buffer.from("ARM-JPEG"),
    "baked.png": Buffer.from("BAKED-RGBA-PNG-BYTES")
  };
  return { gltf, resources, resolve: (uri) => resources[uri] };
}

describe("pack path: strip maps / replace base colour / prune", () => {
  test("parseArgs accepts --base-color / --strip-maps only together with --pack", () => {
    expect(parseArgs(["fern", "--pack", "--strip-maps", "--base-color", "x.png"])).toMatchObject({ pack: true, stripMaps: true, baseColor: "x.png" });
    expect(() => parseArgs(["fern", "--strip-maps"])).toThrow("--pack");
    expect(() => parseArgs(["fern", "--base-color", "x.png"])).toThrow("--pack");
  });

  test("stripMaterialMaps keeps only the base colour texture, zeroes metalness and prunes orphan textures / images", () => {
    const { gltf } = sampleGltf();
    const stripped = stripMaterialMaps(gltf);
    const material = stripped.materials[0];
    expect(material).not.toHaveProperty("normalTexture");
    expect(material).not.toHaveProperty("occlusionTexture");
    expect(material.pbrMetallicRoughness).not.toHaveProperty("metallicRoughnessTexture");
    expect(material.pbrMetallicRoughness.metallicFactor).toBe(0);
    expect(material.pbrMetallicRoughness.baseColorTexture).toEqual({ index: 0 });
    expect(stripped.textures).toEqual([{ sampler: 0, source: 0 }]);
    expect(stripped.images).toEqual([{ uri: "textures/diff.jpg" }]);
    expect(stripped.materials[0].alphaMode).toBe("MASK");
    expect(gltf.textures).toHaveLength(3); // 输入不被改动
  });

  test("replaceBaseColorImage points every base colour slot at the new image (sampler reused) and drops the old one", () => {
    const { gltf } = sampleGltf();
    const replaced = replaceBaseColorImage(stripMaterialMaps(gltf), { uri: "baked.png", name: "baked" });
    expect(replaced.images).toEqual([{ uri: "baked.png", mimeType: "image/png", name: "baked" }]);
    expect(replaced.textures).toEqual([{ sampler: 0, source: 0 }]);
    expect(replaced.materials[0].pbrMetallicRoughness.baseColorTexture).toEqual({ index: 0 });
    expect(MIME_BY_EXTENSION[".webp"]).toBe("image/webp");
    // 没有底色槽的材质不受影响，新图因无引用被清掉
    const bare = replaceBaseColorImage({ asset: { version: "2.0" }, materials: [{ name: "flat" }] }, { uri: "baked.png" });
    expect(bare).not.toHaveProperty("images");
    expect(bare).not.toHaveProperty("textures");
  });

  test("pruneUnusedResources reindexes bufferViews used by accessors / sparse / images / draco", () => {
    const json = {
      asset: { version: "2.0" },
      materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 1 } } }],
      textures: [{ source: 0 }, { source: 1 }],
      images: [{ bufferView: 0 }, { bufferView: 3 }],
      accessors: [{ bufferView: 2, sparse: { indices: { bufferView: 4 }, values: { bufferView: 5 } } }],
      meshes: [{ primitives: [{ attributes: {}, extensions: { KHR_draco_mesh_compression: { bufferView: 6 } } }] }],
      bufferViews: [0, 1, 2, 3, 4, 5, 6].map((index) => ({ buffer: 0, byteOffset: index * 8, byteLength: 8 }))
    };
    const pruned = pruneUnusedResources(json);
    expect(pruned.textures).toEqual([{ source: 0 }]);
    expect(pruned.images).toEqual([{ bufferView: 1 }]);
    expect(pruned.materials[0].pbrMetallicRoughness.baseColorTexture).toEqual({ index: 0 });
    expect(pruned.bufferViews.map((view) => view.byteOffset)).toEqual([16, 24, 32, 40, 48]); // 原 2,3,4,5,6
    expect(pruned.accessors[0]).toEqual({ bufferView: 0, sparse: { indices: { bufferView: 2 }, values: { bufferView: 3 } } });
    expect(pruned.meshes[0].primitives[0].extensions.KHR_draco_mesh_compression.bufferView).toBe(4);
  });
});

describe("pack path: GLB round trip", () => {
  test("packGltf embeds only the images that survive stripping, and a GLB can be re-packed from its own binary", () => {
    const { gltf, resolve } = sampleGltf();
    const full = packGltf(gltf, resolve);
    const lean = packGltf(replaceBaseColorImage(stripMaterialMaps(gltf), { uri: "baked.png" }), resolve);
    expect(lean.glb.length).toBeLessThan(full.glb.length);
    const parsedLean = readGlb(lean.glb);
    expect(parsedLean.json.images).toEqual([{ mimeType: "image/png", bufferView: 2 }]);
    expect(parsedLean.json.bufferViews).toHaveLength(3);
    expect(parsedLean.binary.subarray(parsedLean.json.bufferViews[2].byteOffset, parsedLean.json.bufferViews[2].byteOffset + 20).toString()).toBe("BAKED-RGBA-PNG-BYTES");
    // GLB → 去贴图 → GLB：几何字节按 bufferView 逐个拷贝，旧贴图字节不再残留
    const parsedFull = readGlb(full.glb);
    const repacked = packGltf(stripMaterialMaps(parsedFull.json), () => {
      throw new Error("不应读取外部资源");
    }, { binary: parsedFull.binary });
    const parsedRepacked = readGlb(repacked.glb);
    expect(parsedRepacked.json.images).toEqual([{ mimeType: "image/jpeg", bufferView: 2 }]);
    expect(parsedRepacked.binaryLength).toBeLessThan(parsedFull.binaryLength);
    expect(parsedRepacked.json.bufferViews[1]).toEqual({ buffer: 0, byteOffset: 36, byteLength: 6 });
    expect(gltfTriangles(parsedRepacked.json)).toBe(1);
    expect(() => packGltf(parsedFull.json, resolve)).toThrow("缺少 uri");
    expect(() => packGltf({ ...gltf, extensionsUsed: ["EXT_meshopt_compression"] }, resolve)).toThrow("EXT_meshopt_compression");
  });

  test("gltfBounds honours node scale / translation, variantBounds reports each root node, manifestSnippet takes overrides", () => {
    const { gltf } = sampleGltf();
    expect(gltfBounds(gltf)).toEqual({ min: [0, 0, 0], max: [4, 2, 0] });
    expect(gltfBounds(gltf, [0])).toEqual({ min: [0, 0, 0], max: [1, 1, 0] });
    const variants = variantBounds(gltf);
    expect(variants.map(({ name }) => name)).toEqual(["clump_a", "clump_b"]);
    expect(variants[1].bounds).toEqual({ min: [2, 0, 0], max: [4, 2, 0] });
    const snippet = manifestSnippet({ id: "x", file: "x.glb", bounds: gltfBounds(gltf), heightM: 2, spreadM: 2, variants: ["clump_a", "clump_b"] }).x;
    expect(snippet).toMatchObject({ heightM: 2, spreadM: 2, variants: ["clump_a", "clump_b"] });
    expect(manifestSnippet({ id: "x", file: "x.glb", bounds: gltfBounds(gltf) }).x).toMatchObject({ heightM: 2, spreadM: 4 });
  });
});
