import { describe, expect, test } from "vitest";

import { SCENE_LEVELS, plantGroundY, withDefaultPlantPositions } from "./GardenScene.jsx";
import { createDefaultState } from "./fixtures.js";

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

  test("starts from deliberate individual positions instead of wide generated offsets", () => {
    const state = withDefaultPlantPositions(createDefaultState());
    const rose = state.plants.find((plant) => plant.plantId === "rose");
    const perennial = state.plants.find((plant) => plant.plantId === "perennial");

    expect(rose.count).toBe(4);
    expect(rose.specimens).toHaveLength(4);
    expect(rose.specimens.every((specimen) => specimen.x < -3)).toBe(true);
    expect(perennial.count).toBe(18);
    expect(perennial.specimens).toHaveLength(18);
    expect(perennial.specimens.every((specimen) => Math.abs(specimen.x) >= 1)).toBe(true);
  });
});
