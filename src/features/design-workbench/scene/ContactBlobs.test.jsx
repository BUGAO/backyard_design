import { render } from "@testing-library/react";
import * as THREE from "three";
import { describe, expect, test } from "vitest";

import { createBuiltinTemplate, createDefaultState } from "../fixtures.js";
import { SURFACE_Y, resolveSpecimenPositions, surfaceYAt, withNormalizedState } from "../geometry.js";
import {
  BLOB_COLOR,
  BLOB_LIFT_M,
  BLOB_OPACITY,
  BLOB_RADIUS_FACTOR,
  BLOB_TEXTURE_SIZE,
  ContactBlobs,
  applyBlobInstances,
  blobBaseY,
  blobCapacity,
  blobPixels,
  blobRadius,
  getBlobGeometry,
  getBlobMaterial,
  layoutContactBlobs
} from "./ContactBlobs.jsx";

const template = createBuiltinTemplate();
const state = withNormalizedState(template, createDefaultState());
const plantsById = {
  hydrangea: { id: "hydrangea", matureSpreadM: 1.2, spacingM: 1.25 },
  rose: { id: "rose", matureSpreadM: 0.9, spacingM: 0.6 },
  peony: { id: "peony", matureSpreadM: 0.8, spacingM: 0.8 },
  evergreen: { id: "evergreen", matureSpreadM: 1.0, spacingM: 1.2 },
  perennial: { id: "perennial", matureSpreadM: 0.4, spacingM: 0.5 },
  grass: { id: "grass", matureSpreadM: 0.6, spacingM: 0.9 }
};

describe("接触阴影贴片布局", () => {
  test("每株一个贴片：位置与 Planting 同源（resolveSpecimenPositions + surfaceYAt），抬 0.012m，半径 = 冠幅 × 0.45", () => {
    const blobs = layoutContactBlobs(template, state, plantsById);
    const expectedCount = state.plants.filter((group) => group.enabled && group.count > 0).reduce((sum, group) => sum + group.count, 0);
    expect(blobs).toHaveLength(expectedCount);
    for (const group of state.plants) {
      const profile = plantsById[group.plantId];
      resolveSpecimenPositions(template, group, profile?.spacingM).forEach((specimen) => {
        const blob = blobs.find((entry) => entry.id === specimen.id);
        expect(blob).toBeTruthy();
        expect(blob.x).toBe(specimen.x);
        expect(blob.z).toBe(specimen.z);
        expect(blob.y).toBeCloseTo(surfaceYAt(template, specimen.x, specimen.z) + BLOB_LIFT_M);
        expect(blob.radius).toBeCloseTo((profile?.matureSpreadM || 0.5) * BLOB_RADIUS_FACTOR);
      });
    }
    // 床里的株站在板面上（绣球在台地上的床外、月季在挡土墙沿种植带里）
    const rose = blobs.find((blob) => blob.id.startsWith("rose"));
    expect(rose.y).toBeGreaterThan(BLOB_LIFT_M);
  });

  test("禁用组 / 零株组跳过；没有档案的物种按 0.5m 冠幅兜底", () => {
    const disabled = { ...state, plants: state.plants.map((group) => (group.plantId === "rose" ? { ...group, enabled: false } : group)) };
    expect(layoutContactBlobs(template, disabled, plantsById).some((blob) => blob.id.startsWith("rose"))).toBe(false);
    const empty = { ...state, plants: state.plants.map((group) => (group.plantId === "rose" ? { ...group, count: 0 } : group)) };
    expect(layoutContactBlobs(template, empty, plantsById).some((blob) => blob.id.startsWith("rose"))).toBe(false);
    expect(blobRadius(undefined)).toBeCloseTo(0.5 * BLOB_RADIUS_FACTOR);
    expect(blobRadius({ matureSpreadM: 2 })).toBeCloseTo(0.9);
    expect(layoutContactBlobs(template, { plants: [] }, plantsById)).toEqual([]);
    expect(layoutContactBlobs(template, null, plantsById)).toEqual([]);
  });

  test("落在草坪 / 砾石表面上的株抬到表面顶（否则被表面片盖住）；床里仍按板面", () => {
    const withLawn = {
      ...template,
      surfaces: [{ id: "lawn-1", shape: "rectangle", surface: "lawn", x: -3, z: 3, width: 2, depth: 1.5 }]
    };
    expect(blobBaseY(withLawn, -3, 3)).toBeCloseTo(SURFACE_Y);
    expect(blobBaseY(withLawn, 3, 3)).toBe(0);
    expect(blobBaseY(template, 0, 1.15)).toBeCloseTo(surfaceYAt(template, 0, 1.15));
    const onLawn = { plants: [{ plantId: "grass", enabled: true, count: 1, x: -3, z: 3, specimens: [{ id: "g-1", x: -3, z: 3 }] }] };
    expect(layoutContactBlobs(withLawn, onLawn, plantsById)[0].y).toBeCloseTo(SURFACE_Y + BLOB_LIFT_M);
  });
});

describe("实例化与贴图", () => {
  test("容量按 2 的幂增长，最少 16", () => {
    expect(blobCapacity(0)).toBe(16);
    expect(blobCapacity(16)).toBe(16);
    expect(blobCapacity(17)).toBe(32);
    expect(blobCapacity(100)).toBe(128);
  });

  test("applyBlobInstances：半径进缩放、位置进平移，count 与 needsUpdate 同步；超出容量截断", () => {
    const mesh = new THREE.InstancedMesh(getBlobGeometry(), getBlobMaterial(), 4);
    const blobs = [
      { x: 1, y: 0.1, z: -2, radius: 0.45 },
      { x: -1.5, y: 0.83, z: 0.5, radius: 0.27 }
    ];
    const versionBefore = mesh.instanceMatrix.version;
    expect(applyBlobInstances(mesh, blobs)).toBe(2);
    expect(mesh.count).toBe(2);
    // three 的 needsUpdate 是只写的 setter（递增 version）
    expect(mesh.instanceMatrix.version).toBe(versionBefore + 1);
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    mesh.getMatrixAt(1, matrix);
    matrix.decompose(position, new THREE.Quaternion(), scale);
    expect(position.x).toBeCloseTo(-1.5);
    expect(position.y).toBeCloseTo(0.83);
    expect(position.z).toBeCloseTo(0.5);
    expect(scale.x).toBeCloseTo(0.27);
    expect(scale.y).toBeCloseTo(1);
    expect(scale.z).toBeCloseTo(0.27);
    expect(applyBlobInstances(mesh, new Array(9).fill(blobs[0]))).toBe(4);
    expect(mesh.count).toBe(4);
  });

  test("径向渐变贴图：中心不透明、边缘透明、沿半径单调递减，RGB 全白；材质半透明、不写深度、暗绿色", () => {
    const pixels = blobPixels(BLOB_TEXTURE_SIZE);
    expect(pixels).toHaveLength(BLOB_TEXTURE_SIZE * BLOB_TEXTURE_SIZE * 4);
    const alphaAt = (x, y) => pixels[(y * BLOB_TEXTURE_SIZE + x) * 4 + 3];
    const mid = BLOB_TEXTURE_SIZE / 2;
    expect(alphaAt(mid, mid)).toBeGreaterThan(250);
    expect(alphaAt(0, 0)).toBe(0);
    expect(alphaAt(BLOB_TEXTURE_SIZE - 1, mid)).toBeLessThan(8);
    let previous = 256;
    for (let x = mid; x < BLOB_TEXTURE_SIZE; x += 1) {
      const alpha = alphaAt(x, mid);
      expect(alpha).toBeLessThanOrEqual(previous);
      previous = alpha;
    }
    expect(pixels[0]).toBe(255);
    expect(pixels[1]).toBe(255);
    expect(pixels[2]).toBe(255);
    const material = getBlobMaterial();
    expect(getBlobMaterial()).toBe(material);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.opacity).toBe(BLOB_OPACITY);
    expect(material.color.getHexString()).toBe(BLOB_COLOR.slice(1));
    expect(material.map).toBeInstanceOf(THREE.DataTexture);
    expect(getBlobGeometry()).toBe(getBlobGeometry());
  });

  test("组件烟雾：渲染成一个 primitive（无指针事件 handler）", () => {
    const { container } = render(<ContactBlobs state={state} template={template} plantsById={plantsById} />);
    expect(container.querySelectorAll("primitive")).toHaveLength(1);
  });
});
