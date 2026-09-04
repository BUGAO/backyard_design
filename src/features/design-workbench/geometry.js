// Template-driven geometry pure functions shared by the 3D scene and the
// workbench. Coordinates are template metres: X runs west→east, Z runs
// back(north)→front(south), origin at the garden centre.
//
// Terrain is fully data-driven: template.terraces raise rectangular ground
// regions to their elevation; everything else sits at 0. Hardscape objects
// (template.structures) are parametric and rendered by the scene from data.

export function templateSize(template) {
  if (!template || !template.widthM || !template.depthM) {
    return { widthM: 12.8, depthM: 8.6 };
  }
  return { widthM: template.widthM, depthM: template.depthM };
}

export function templateBounds(template) {
  const { widthM, depthM } = templateSize(template);
  const halfWidth = Math.max(widthM / 2 - 0.2, 0.4);
  const halfDepth = Math.max(depthM / 2 - 0.2, 0.4);
  return { minX: -halfWidth, maxX: halfWidth, minZ: -halfDepth, maxZ: halfDepth };
}

// Ground height at a point: the last terrace containing the point wins.
export function groundYAt(template, x, z) {
  let elevation = 0;
  for (const terrace of template?.terraces || []) {
    if (
      Math.abs(x - terrace.x) <= (terrace.width || 0) / 2 &&
      Math.abs(z - terrace.z) <= (terrace.depth || 0) / 2
    ) {
      elevation = terrace.elevation || 0;
    }
  }
  return elevation;
}

// Thickness of the solid planting-bed slab rendered by Terrain (BedSlab is a
// box occupying groundY..groundY+BED_SLAB_HEIGHT under the bed centre).
export const BED_SLAB_HEIGHT = 0.09;

function insideArea(area, x, z) {
  if (area.shape === "circle") return Math.hypot(x - area.x, z - area.z) <= (area.radius || 0);
  return Math.abs(x - area.x) <= (area.width || 0) / 2 && Math.abs(z - area.z) <= (area.depth || 0) / 2;
}

// Height of the surface a plant stands on: the ground, raised by the slab of
// every planting bed covering the point. The slab rests on the ground under the
// bed centre (exactly as Terrain renders it), so a bed straddling a terrace edge
// has one slab top everywhere. Used for plant bases, hit proxies and the
// hover / selection rings so they are not hidden inside the opaque slab.
export function surfaceYAt(template, x, z) {
  let y = groundYAt(template, x, z);
  for (const area of template?.plantableAreas || []) {
    if (insideArea(area, x, z)) y = Math.max(y, groundYAt(template, area.x, area.z) + BED_SLAB_HEIGHT);
  }
  return y;
}

// Base height a structure rests on. Stairs rest on the ground at their south
// (low) edge; everything else rests on the ground under its centre.
export function structureBaseY(template, structure) {
  if (structure.kind === "stairs") {
    return groundYAt(template, structure.x, structure.z + (structure.depth || 0) / 2);
  }
  return groundYAt(template, structure.x, structure.z);
}

export function clampPlantPosition(template, x, z) {
  const bounds = templateBounds(template);
  return {
    x: Math.min(bounds.maxX, Math.max(bounds.minX, roundCoordinate(x))),
    z: Math.min(bounds.maxZ, Math.max(bounds.minZ, roundCoordinate(z)))
  };
}

export function plantCenter(selection) {
  const hasX = Number.isFinite(selection.x);
  const hasZ = Number.isFinite(selection.z);
  return [hasX ? selection.x : 0, hasZ ? selection.z : 0];
}

// Concentric ring layout around the cluster centre, spaced by the plant's
// recommended spacing so generated placements start rule-compliant.
export function generateClusterPositions(template, center, count, spacingM = 0.5) {
  const positions = [];
  const spacing = Math.max(spacingM, 0.2);
  let placed = 0;
  let ring = 0;
  while (placed < count && ring < 12) {
    const ringCount = ring === 0 ? 1 : ring * 6;
    for (let index = 0; index < ringCount && placed < count; index += 1) {
      const angle = (index / ringCount) * Math.PI * 2 + ring * 0.5;
      const radius = ring * spacing;
      const next = clampPlantPosition(template, center[0] + Math.cos(angle) * radius, center[1] + Math.sin(angle) * radius);
      positions.push({ x: next.x, z: next.z });
      placed += 1;
    }
    ring += 1;
  }
  return positions;
}

export function normalizePlantSpecimens(template, selection, count = selection.count, spacingM = 0.5) {
  if (count <= 0) return [];
  const capped = Math.min(Math.max(count, 0), 48);
  const generated = generateClusterPositions(template, plantCenter(selection), capped, spacingM);
  const existing = Array.isArray(selection.specimens) ? selection.specimens : [];
  return generated.map((position, index) => {
    const specimen = existing[index];
    const fallbackId = `${selection.plantId}-${index + 1}`;
    if (!specimen || !Number.isFinite(specimen.x) || !Number.isFinite(specimen.z)) {
      return { id: specimen?.id || fallbackId, x: position.x, z: position.z };
    }
    const next = clampPlantPosition(template, specimen.x, specimen.z);
    return { id: specimen.id || fallbackId, x: next.x, z: next.z };
  });
}

export function resolveSpecimenPositions(template, selection, spacingM = 0.5) {
  return normalizePlantSpecimens(template, selection, selection.count, spacingM);
}

// Ensure every plant selection carries coordinates and specimens, and that
// custom plants defined by the design are placeable (legacy designs stored
// custom plants without a matching selection).
export function withNormalizedState(template, state) {
  const selectionIds = new Set((state.plants || []).map((plant) => plant.plantId));
  const migratedSelections = (state.customPlants || [])
    .filter((custom) => !selectionIds.has(custom.id) && custom.count > 0)
    .map((custom) => ({
      plantId: custom.id,
      zoneId: custom.zoneId || "",
      x: 0.95,
      z: -2.55,
      count: custom.count,
      color: custom.color || "#6f9c61",
      enabled: true,
      specimens: []
    }));
  return {
    ...state,
    plants: [...(state.plants || []), ...migratedSelections].map((plant) => {
      const [x, z] = plantCenter(plant);
      const seeded = { ...plant, x, z };
      return { ...seeded, specimens: normalizePlantSpecimens(template, seeded, plant.count) };
    }),
    customPlants: state.customPlants || []
  };
}

// Anchor for a newly added plant: the centre of the first planting bed,
// falling back to the garden centre.
function defaultDropPoint(template) {
  const bed = (template?.plantableAreas || [])[0];
  if (bed) return { x: bed.x, z: bed.z };
  return { x: 0, z: 0 };
}

// Spiral search shared by the drop-point helpers: start at `base` and walk
// outwards ring by ring (spaced by `spacing`) until the candidate is at least
// one spacing away from every occupied centre. Falls back to the start point
// after 12 rings.
function spiralFreePoint(template, base, spacing, centers) {
  const isFree = (x, z) => centers.every(([cx, cz]) => Math.hypot(cx - x, cz - z) >= spacing - 1e-6);
  const start = clampPlantPosition(template, base.x, base.z);
  if (isFree(start.x, start.z)) return start;
  for (let ring = 1; ring <= 12; ring += 1) {
    const ringCount = ring * 6;
    for (let index = 0; index < ringCount; index += 1) {
      const angle = (index / ringCount) * Math.PI * 2 + ring * 0.5;
      const radius = ring * spacing;
      const candidate = clampPlantPosition(template, base.x + Math.cos(angle) * radius, base.z + Math.sin(angle) * radius);
      if (isFree(candidate.x, candidate.z)) return candidate;
    }
  }
  return start;
}

// Drop point for a newly added cluster that does not sit on top of an existing
// one: start at defaultDropPoint and spiral outwards (spaced by the plant's
// spacing) until the point is at least one spacing away from every enabled
// cluster centre.
export function nextDropPoint(template, state, profile) {
  const spacing = Math.max(profile?.spacingM || 0.5, 0.3);
  const centers = (state?.plants || [])
    .filter((plant) => plant.enabled !== false && (plant.count ?? 1) > 0)
    .map(plantCenter);
  return spiralFreePoint(template, defaultDropPoint(template), spacing, centers);
}

// Drop point for a new template item (structure / terrace / bed / exclusion)
// that does not sit on top of an existing item: the same spiral, starting at
// the kind's default anchor with every template item centre treated as
// occupied. Spacing grows with the footprint (half its longer side, 1–2 m).
export function nextTemplateDropPoint(template, base, footprint) {
  const longest = Math.max(footprint?.width || 0, footprint?.depth || 0, (footprint?.radius || 0) * 2);
  const spacing = Math.min(Math.max(longest / 2, 1), 2);
  const centers = [
    ...(template?.structures || []),
    ...(template?.terraces || []),
    ...(template?.plantableAreas || []),
    ...(template?.exclusionAreas || [])
  ].map((item) => [item.x, item.z]);
  return spiralFreePoint(template, base, spacing, centers);
}

// Template items may overhang the garden edge by 0.2 m (walls and fences sit
// on the boundary); used by moves and by drop points alike.
export function clampTemplateItemPosition(template, x, z) {
  const bounds = templateBounds(template);
  return {
    x: Math.min(bounds.maxX + 0.2, Math.max(bounds.minX - 0.2, x)),
    z: Math.min(bounds.maxZ + 0.2, Math.max(bounds.minZ - 0.2, z))
  };
}

// Footprint of one specimen — radius from the mature spread, height from the
// mature height — shared by the hit proxies and the palette ghost.
export function specimenFootprint(profile) {
  return {
    radius: Math.max((profile?.matureSpreadM || 0.5) / 2, 0.25),
    height: Math.max(profile?.matureHeightM || 0.5, 0.4)
  };
}

// Round to a step (0.05 m for template items); trims 1.2500000000000002-style
// floating-point tails.
export function roundTo(value, step = 0.05) {
  const rounded = Math.round(value / step) * step;
  return Number(rounded.toFixed(6));
}

// Look up a template item (terrace / structure / bed / exclusion) by kind and
// id. Shared by the editor mutations, the selection card and the scene.
export function findTemplateItem(template, kind, id) {
  if (!template) return null;
  if (kind === "terrace") return (template.terraces || []).find((item) => item.id === id);
  if (kind === "structure") return (template.structures || []).find((item) => item.id === id);
  if (kind === "area") return (template.plantableAreas || []).find((item) => item.id === id);
  if (kind === "exclusion") return (template.exclusionAreas || []).find((item) => item.id === id);
  return null;
}

function roundCoordinate(value) {
  return Math.round(value * 100) / 100;
}
