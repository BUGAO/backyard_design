import { describe, expect, test } from "vitest";

import { SCENE_LEVELS, plantGroundY } from "./GardenScene.jsx";

describe("GardenScene terrain levels", () => {
  test("keeps the upper terrace soil at least as high as the retaining wall top", () => {
    expect(SCENE_LEVELS.upperGroundY).toBeGreaterThanOrEqual(SCENE_LEVELS.retainingWallTopY);
  });

  test("places upper-bed plants on the raised terrace and lower-edge plants on the lower lawn", () => {
    expect(plantGroundY("hydrangea")).toBeCloseTo(SCENE_LEVELS.upperGroundY);
    expect(plantGroundY("rose")).toBeCloseTo(SCENE_LEVELS.upperGroundY);
    expect(plantGroundY("peony")).toBeCloseTo(SCENE_LEVELS.upperGroundY);
    expect(plantGroundY("evergreen")).toBeCloseTo(SCENE_LEVELS.upperGroundY);
    expect(plantGroundY("perennial")).toBeCloseTo(SCENE_LEVELS.lowerGroundY);
    expect(plantGroundY("grass")).toBeCloseTo(SCENE_LEVELS.lowerGroundY);
  });
});
