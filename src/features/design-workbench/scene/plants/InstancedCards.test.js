import * as THREE from "three";
import { describe, expect, test } from "vitest";

import { CARD_GEOMETRIES, SELECTED_SHADE, STEM_GEOMETRY, cardGeometry, createInstancedPart, fillInstances } from "./InstancedCards.jsx";

function bounds(geometry) {
  geometry.computeBoundingBox();
  return geometry.boundingBox;
}

describe("InstancedCards：共享几何与实例填充（不依赖 WebGL）", () => {
  test("卡几何：center 以卡心为原点、base 以底边中点为原点；curved 三段弯曲", () => {
    expect(cardGeometry()).toBe(CARD_GEOMETRIES["center:flat"]);
    expect(cardGeometry("base", true)).toBe(CARD_GEOMETRIES["base:curved"]);
    expect(bounds(CARD_GEOMETRIES["center:flat"]).min.y).toBeCloseTo(-0.5, 6);
    expect(bounds(CARD_GEOMETRIES["base:flat"]).min.y).toBeCloseTo(0, 6);
    expect(bounds(CARD_GEOMETRIES["base:flat"]).max.y).toBeCloseTo(1, 6);
    const curved = CARD_GEOMETRIES["center:curved"];
    expect(curved.attributes.position.count).toBe(8);
    expect(bounds(curved).min.z).toBeLessThan(-0.1);
    expect(bounds(curved).max.z).toBeCloseTo(0, 6);
    expect(bounds(CARD_GEOMETRIES["base:curved"]).min.y).toBeCloseTo(0, 6);
    // 茎：底在原点、高 1
    expect(bounds(STEM_GEOMETRY).min.y).toBeCloseTo(0, 6);
    expect(bounds(STEM_GEOMETRY).max.y).toBeCloseTo(1, 6);
  });

  test("createInstancedPart：克隆几何 + aBend 实例属性、frustumCulled=false、初始 count 0", () => {
    const material = new THREE.MeshStandardMaterial();
    const mesh = createInstancedPart(CARD_GEOMETRIES["center:flat"], material, 5);
    expect(mesh).toBeInstanceOf(THREE.InstancedMesh);
    expect(mesh.geometry).not.toBe(CARD_GEOMETRIES["center:flat"]);
    expect(mesh.geometry.getAttribute("aBend")).toBeInstanceOf(THREE.InstancedBufferAttribute);
    expect(mesh.geometry.getAttribute("aBend").count).toBe(5);
    expect(mesh.instanceMatrix.count).toBe(5);
    expect(mesh.count).toBe(0);
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.material).toBe(material);
    expect(createInstancedPart(STEM_GEOMETRY, material, 0).instanceMatrix.count).toBe(1);
  });

  test("fillInstances：写入矩阵 / 明暗 / 弯向，选中株提亮，超出容量截断", () => {
    const mesh = createInstancedPart(CARD_GEOMETRIES["center:flat"], new THREE.MeshStandardMaterial(), 3);
    const instances = [
      { position: [1, 2, 3], rotation: [0, Math.PI / 2, 0], scale: [0.2, 0.3, 1], shade: 0.9, bend: [1, 0, 0], specimen: 0 },
      { position: [-1, 0, 0], rotation: [0, 0, 0], scale: [0.5, 0.5], shade: 1, bend: [0, 1, 0], specimen: 1 },
      { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], specimen: 2 },
      { position: [9, 9, 9], rotation: [0, 0, 0], scale: [1, 1, 1], specimen: 3 }
    ];
    const matrixVersion = mesh.instanceMatrix.version;
    expect(fillInstances(mesh, instances, { selectedSpecimen: 1 })).toBe(3);
    expect(mesh.count).toBe(3);
    // three 的 needsUpdate 是只写的 setter：写入后 version 递增
    expect(mesh.instanceMatrix.version).toBeGreaterThan(matrixVersion);

    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    mesh.getMatrixAt(0, matrix);
    matrix.decompose(position, quaternion, scale);
    expect(position.toArray().map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 2, 3]);
    expect(scale.toArray().map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0.2, 0.3, 1]);
    // 绕 Y 转 90°：局部 +Z 朝向世界 +X
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(quaternion);
    expect(forward.x).toBeCloseTo(1, 6);
    mesh.getMatrixAt(1, matrix);
    matrix.decompose(position, quaternion, scale);
    expect(scale.z).toBeCloseTo(1, 6);

    const color = new THREE.Color();
    mesh.getColorAt(0, color);
    expect(color.r).toBeCloseTo(0.9, 5);
    mesh.getColorAt(1, color);
    expect(color.r).toBeCloseTo(SELECTED_SHADE, 5);
    mesh.getColorAt(2, color);
    expect(color.r).toBeCloseTo(1, 5);
    expect(mesh.instanceColor.version).toBeGreaterThan(0);

    const bend = mesh.geometry.getAttribute("aBend");
    expect([bend.getX(0), bend.getY(0), bend.getZ(0)]).toEqual([1, 0, 0]);
    expect([bend.getX(2), bend.getY(2), bend.getZ(2)]).toEqual([0, 1, 0]);
    expect(bend.version).toBeGreaterThan(0);

    // 不再选中：明暗回到原值
    fillInstances(mesh, instances, { selectedSpecimen: null });
    mesh.getColorAt(1, color);
    expect(color.r).toBeCloseTo(1, 5);
    mesh.geometry.dispose();
    mesh.dispose();
  });
});
