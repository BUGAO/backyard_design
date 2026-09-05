import * as THREE from "three";
import { describe, expect, test } from "vitest";

import { createRandom } from "./painters/common.js";
import { trunk } from "./parts.js";
import { TRUNK_GEOMETRY_LIMIT, trunkGeometryCacheSize, trunkGeometryFor } from "./PlantBodies.jsx";

function trunkPart(key, height) {
  return { key, segments: trunk({ random: createRandom(1), height, radius: 0.08, branches: 2, subBranches: 1 }).segments };
}

describe("PlantBodies：树干几何缓存是有界 LRU", () => {
  test("同键复用一份几何；超过上限时释放最久未用的那份，最近用过的保住", () => {
    const first = trunkGeometryFor(trunkPart("lru-0", 1));
    expect(first).toBeInstanceOf(THREE.BufferGeometry);
    expect(trunkGeometryFor(trunkPart("lru-0", 1))).toBe(first);
    let disposed = false;
    first.addEventListener("dispose", () => {
      disposed = true;
    });
    const created = {};
    for (let index = 1; index < TRUNK_GEOMETRY_LIMIT; index += 1) created[`lru-${index}`] = trunkGeometryFor(trunkPart(`lru-${index}`, 1 + index * 0.01));
    expect(trunkGeometryCacheSize()).toBeLessThanOrEqual(TRUNK_GEOMETRY_LIMIT);
    // 再取一次 lru-0 → 它成为最近使用；接下来两个新键挤出去的是最久未用的 lru-1 / lru-2
    expect(trunkGeometryFor(trunkPart("lru-0", 1))).toBe(first);
    let evicted = 0;
    created["lru-1"].addEventListener("dispose", () => {
      evicted += 1;
    });
    trunkGeometryFor(trunkPart("lru-extra-a", 2));
    trunkGeometryFor(trunkPart("lru-extra-b", 2.1));
    expect(trunkGeometryCacheSize()).toBe(TRUNK_GEOMETRY_LIMIT);
    expect(disposed).toBe(false);
    expect(evicted).toBe(1);
    expect(trunkGeometryFor(trunkPart("lru-0", 1))).toBe(first);
    expect(trunkGeometryFor(trunkPart("lru-1", 1.01))).not.toBe(created["lru-1"]);
    expect(trunkGeometryFor(trunkPart("lru-4", 1.04))).toBe(created["lru-4"]);
  });
});
