// Template-driven geometry pure functions shared by the 3D scene and the
// workbench. Coordinates are template metres: X runs west→east, Z runs
// back(north)→front(south), origin at the garden centre.
//
// Terrain is fully data-driven: template.terraces raise rectangular ground
// regions to their elevation; everything else sits at 0. Hardscape objects
// (template.structures) are parametric and rendered by the scene from data.
//
// Areas (plantableAreas / exclusionAreas / surfaces) are rectangles, circles or
// polygons. Polygon `points` are [dx, dz] offsets RELATIVE to the anchor (x, z);
// the anchor is the polygon centroid after every edit (normalizePolygonArea is
// the only writer, the Go side only validates). Every "is this point inside"
// question goes through areaContains so all three shapes behave the same.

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

// Thickness of the solid planting-bed slab rendered by Terrain (the slab
// occupies groundY..groundY+BED_SLAB_HEIGHT under the bed anchor).
export const BED_SLAB_HEIGHT = 0.09;
// Surface patches (path / paving / gravel / lawn / deck) float this much above
// the ground they sit on: above the terrace top plane and the plan grid (0.02).
export const SURFACE_Y = 0.03;
// Exclusion patches sit above surfaces (a root zone over a path stays visible).
export const EXCLUSION_Y = 0.065;

// —— Surfaces ——
export const SURFACE_KINDS = ["path", "paving", "gravel", "lawn", "deck"];
// Default footprint of a new surface, by kind (drawing fallback and palette ghost).
export const SURFACE_DEFAULT_SIZES = {
  path: { width: 3, depth: 0.9 },
  paving: { width: 2.4, depth: 1.8 },
  gravel: { width: 2.4, depth: 1.8 },
  lawn: { width: 3, depth: 2 },
  deck: { width: 3, depth: 2.4 }
};
// Default footprint of a new polygon bed / exclusion (same numbers as the
// rectangle defaults in store/commands.js TEMPLATE_ITEM_DEFAULTS).
export const POLYGON_DEFAULT_SIZES = {
  area: { width: 2.4, depth: 1.4 },
  exclusion: { width: 1.6, depth: 1.0 }
};

// —— Polygons ——
export const VERTEX_SNAP_M = 0.1;
export const MIN_POLYGON_POINTS = 3;
export const MAX_POLYGON_POINTS = 64;
// Smallest polygon the Go validator accepts (spatial.ValidateArea: area >= 0.01 m²).
export const MIN_POLYGON_AREA_M2 = 0.01;

export function isPolygon(area) {
  return Boolean(area) && area.shape === "polygon" && Array.isArray(area.points) && area.points.length >= MIN_POLYGON_POINTS;
}

// Accept [x, z] pairs and { x, z } objects wherever a single point is passed in.
function pairOf(point) {
  if (Array.isArray(point)) return [point[0], point[1]];
  return [point?.x ?? 0, point?.z ?? 0];
}

// Corners of a width × depth rectangle around the origin (north-west first, clockwise seen from above).
export function rectPolygonPoints(width, depth) {
  const hw = (width || 0) / 2;
  const hd = (depth || 0) / 2;
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd]
  ];
}

// Regular polygon approximating a circle around the origin, first vertex due east.
export function circlePolygonPoints(radius, segments = 16) {
  const count = Math.max(Math.round(segments), 3);
  const r = radius || 0;
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2;
    return [r * Math.cos(angle), r * Math.sin(angle)];
  });
}

// Corners of a width × depth rectangle centred on (x, z) and rotated by
// rotationDeg, in the order nw, ne, se, sw. Same convention as Structures.jsx
// (rotation.y = −θ): local (lx, lz) → world c + lx·u + lz·v with
// u = (cos θ, sin θ), v = (−sin θ, cos θ), so θ = 90° turns the local east end
// towards world +Z (south) — clockwise on the plan. Shared by the plan symbols,
// snapping (rotated structure AABB) and box selection.
const DEG = Math.PI / 180;

export function rotatedRectCorners(x, z, width, depth, rotationDeg = 0) {
  const theta = (rotationDeg || 0) * DEG;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const hw = (width || 0) / 2;
  const hd = (depth || 0) / 2;
  const cx = x || 0;
  const cz = z || 0;
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd]
  ].map(([lx, lz]) => [cx + lx * cos - lz * sin, cz + lx * sin + lz * cos]);
}

// Absolute outline of an area: polygon offsets + anchor; rectangles give their
// 4 corners, circles a 32-gon (outlines / snapping; containment stays exact).
export function areaPoints(area) {
  if (!area) return [];
  const x = area.x || 0;
  const z = area.z || 0;
  let local;
  if (isPolygon(area)) local = area.points.map(pairOf);
  else if (area.shape === "circle") local = circlePolygonPoints(area.radius || 0, 32);
  else local = rectPolygonPoints(area.width || 0, area.depth || 0);
  return local.map(([dx, dz]) => [x + dx, z + dz]);
}

export function relativePoints(absPoints, x, z) {
  return (absPoints || []).map((point) => {
    const [px, pz] = pairOf(point);
    return [px - x, pz - z];
  });
}

// THREE.Shape 2D coordinates for a group rotated −90° about X: shape +y points
// to world −z, so the 2D point is (x, −z). Locked by geometry.polygon.test.js.
export function shapePoints2D(relPoints) {
  return (relPoints || []).map((point) => {
    const [x, z] = pairOf(point);
    return [x, -z];
  });
}

const EPSILON = 1e-9;

function onSegment(px, pz, ax, az, bx, bz) {
  const cross = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
  if (Math.abs(cross) > EPSILON * Math.max(1, Math.hypot(bx - ax, bz - az))) return false;
  return (
    px >= Math.min(ax, bx) - EPSILON &&
    px <= Math.max(ax, bx) + EPSILON &&
    pz >= Math.min(az, bz) - EPSILON &&
    pz <= Math.max(az, bz) + EPSILON
  );
}

// Ray casting with boundary inclusion — same algorithm as spatial.PointInPolygon
// on the Go side (fixtures shared by both test suites).
export function pointInPolygon(points, px, pz) {
  const n = points?.length || 0;
  if (n < 3) return false;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const [xi, zi] = points[i];
    const [xj, zj] = points[j];
    if (onSegment(px, pz, xi, zi, xj, zj)) return true;
    if (zi > pz !== zj > pz) {
      const x = xi + ((pz - zi) * (xj - xi)) / (zj - zi);
      if (px < x) inside = !inside;
    }
  }
  return inside;
}

export function polygonArea(points) {
  const n = points?.length || 0;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    sum += points[j][0] * points[i][1] - points[i][0] * points[j][1];
  }
  return Math.abs(sum) / 2;
}

// Area-weighted centroid; a degenerate (zero-area) ring falls back to the vertex mean.
export function polygonCentroid(points) {
  const n = points?.length || 0;
  if (n === 0) return [0, 0];
  let twiceArea = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const cross = points[j][0] * points[i][1] - points[i][0] * points[j][1];
    twiceArea += cross;
    cx += (points[j][0] + points[i][0]) * cross;
    cz += (points[j][1] + points[i][1]) * cross;
  }
  if (Math.abs(twiceArea) < 1e-12) {
    return [points.reduce((sum, point) => sum + point[0], 0) / n, points.reduce((sum, point) => sum + point[1], 0) / n];
  }
  return [cx / (3 * twiceArea), cz / (3 * twiceArea)];
}

export function polygonBounds(points) {
  if (!points?.length) return { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

function samePoint(a, b) {
  return Math.abs(a[0] - b[0]) <= EPSILON && Math.abs(a[1] - b[1]) <= EPSILON;
}

function orientation(a, b, c) {
  const value = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(value) <= EPSILON) return 0;
  return value > 0 ? 1 : -1;
}

// Closed segments a–b and c–d intersect (touching counts, collinear overlap counts).
function segmentsIntersect(a, b, c, d) {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(c[0], c[1], a[0], a[1], b[0], b[1])) return true;
  if (o2 === 0 && onSegment(d[0], d[1], a[0], a[1], b[0], b[1])) return true;
  if (o3 === 0 && onSegment(a[0], a[1], c[0], c[1], d[0], d[1])) return true;
  if (o4 === 0 && onSegment(b[0], b[1], c[0], c[1], d[0], d[1])) return true;
  return false;
}

// Simple = no zero-length edge and no two non-adjacent edges touching or crossing.
export function isSimplePolygon(points) {
  const n = points?.length || 0;
  if (n < MIN_POLYGON_POINTS) return false;
  for (let i = 0; i < n; i += 1) {
    if (samePoint(points[i], points[(i + 1) % n])) return false;
  }
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      if (adjacent) continue;
      if (segmentsIntersect(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) return false;
    }
  }
  return true;
}

// While drawing: may `next` be appended to the open chain `points` without the
// new edge touching an earlier non-adjacent edge? Appending the first point
// again is the closing edge (adjacent to both the first and the last edge).
export function isSimplePolyline(points, next) {
  const chain = points || [];
  const n = chain.length;
  const tip = pairOf(next);
  if (n === 0) return true;
  const last = chain[n - 1];
  if (samePoint(last, tip)) return false;
  const closing = n >= 2 && samePoint(tip, chain[0]);
  for (let k = 0; k < n - 1; k += 1) {
    if (k === n - 2) continue;
    if (closing && k === 0) continue;
    if (segmentsIntersect(chain[k], chain[k + 1], last, tip)) return false;
  }
  return true;
}

// Why a closed outline cannot be stored (Chinese, ready for the status bar);
// null when it is a valid polygon. Mirrors the Go validator's rules
// (3..64 finite points, simple, area >= MIN_POLYGON_AREA_M2).
export function polygonProblem(points) {
  const list = (points || []).map(pairOf);
  if (list.length < MIN_POLYGON_POINTS) return `多边形至少需要 ${MIN_POLYGON_POINTS} 个顶点`;
  if (list.length > MAX_POLYGON_POINTS) return `多边形最多 ${MAX_POLYGON_POINTS} 个顶点`;
  if (list.some(([x, z]) => !Number.isFinite(x) || !Number.isFinite(z))) return "顶点坐标无效";
  if (!isSimplePolygon(list)) return "多边形的边不能相交";
  if (polygonArea(list) < MIN_POLYGON_AREA_M2) return "多边形面积太小";
  return null;
}

// Does the area cover the point (boundary inclusive)? Rectangles and circles
// are exact; polygons use the absolute outline.
export function areaContains(area, x, z) {
  if (!area) return false;
  if (isPolygon(area)) return pointInPolygon(areaPoints(area), x, z);
  if (area.shape === "circle") return Math.hypot(x - area.x, z - area.z) <= (area.radius || 0);
  return Math.abs(x - area.x) <= (area.width || 0) / 2 && Math.abs(z - area.z) <= (area.depth || 0) / 2;
}

// Axis-aligned footprint { x, z, width, depth }: polygons take their bounding box.
export function areaFootprint(area) {
  if (!area) return { x: 0, z: 0, width: 0, depth: 0 };
  if (isPolygon(area)) {
    const { minX, minZ, maxX, maxZ } = polygonBounds(areaPoints(area));
    return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, width: maxX - minX, depth: maxZ - minZ };
  }
  if (area.shape === "circle") {
    const diameter = (area.radius || 0) * 2;
    return { x: area.x, z: area.z, width: diameter, depth: diameter };
  }
  return { x: area.x, z: area.z, width: area.width || 0, depth: area.depth || 0 };
}

// Top face of an area as rendered by Terrain: the ground under the anchor plus
// the bed slab / surface / exclusion patch offset. Vertex handles and outlines
// sit on this height.
export function areaTopY(template, areaKind, area) {
  const ground = groundYAt(template, area?.x || 0, area?.z || 0);
  if (areaKind === "area") return ground + BED_SLAB_HEIGHT;
  if (areaKind === "surface") return ground + SURFACE_Y;
  if (areaKind === "exclusion") return ground + EXCLUSION_Y;
  return ground;
}

// Snap a point to the vertex grid (0.1 m); trims -0 and float tails.
export function snapPoint(x, z, step = VERTEX_SNAP_M) {
  return [roundTo(x, step), roundTo(z, step)];
}

// Clamp absolute vertices to the garden (template items may overhang 0.2 m), 0.01 m precision.
export function clampPolygonPoints(template, absPoints) {
  return (absPoints || []).map((point) => {
    const [x, z] = pairOf(point);
    const clamped = clampTemplateItemPosition(template, x, z);
    return [roundTo(clamped.x, 0.01), roundTo(clamped.z, 0.01)];
  });
}

// The only writer of polygon data: anchor = centroid of the absolute outline,
// points = offsets rounded to 0.01 m; width / depth / radius are dropped.
export function normalizePolygonArea(area, absPoints) {
  const points = (absPoints || []).map(pairOf);
  const [cx, cz] = polygonCentroid(points);
  const x = roundTo(cx, 0.01);
  const z = roundTo(cz, 0.01);
  const rest = { ...(area || {}) };
  delete rest.width;
  delete rest.depth;
  delete rest.radius;
  return {
    ...rest,
    shape: "polygon",
    x,
    z,
    points: relativePoints(points, x, z).map(([dx, dz]) => [roundTo(dx, 0.01), roundTo(dz, 0.01)])
  };
}

// Insert a vertex before `index` (clamped to the ends); unchanged at the 64-point cap.
export function insertPolygonPoint(points, index, point) {
  const list = points || [];
  if (list.length >= MAX_POLYGON_POINTS) return list;
  const at = Math.min(Math.max(Number.isInteger(index) ? index : list.length, 0), list.length);
  return [...list.slice(0, at), pairOf(point), ...list.slice(at)];
}

// Remove a vertex; a triangle cannot lose a point (unchanged reference).
export function removePolygonPoint(points, index) {
  const list = points || [];
  if (list.length <= MIN_POLYGON_POINTS || !Number.isInteger(index) || index < 0 || index >= list.length) return list;
  return list.filter((_, candidate) => candidate !== index);
}

// Midpoint of every edge i → i+1 (wrapping); inserting at i+1 splits that edge.
export function edgeMidpoints(points) {
  const list = points || [];
  const n = list.length;
  return list.map((point, index) => {
    const next = list[(index + 1) % n];
    return [(point[0] + next[0]) / 2, (point[1] + next[1]) / 2];
  });
}

export function nearestVertex(points, x, z, maxDistance = Infinity) {
  let best = null;
  (points || []).forEach(([px, pz], index) => {
    const distance = Math.hypot(px - x, pz - z);
    if (distance <= maxDistance && (!best || distance < best.distance)) best = { index, distance };
  });
  return best;
}

export function defaultPolygonSize(spec) {
  if (spec?.areaKind === "surface") return SURFACE_DEFAULT_SIZES[spec.surface] || SURFACE_DEFAULT_SIZES.path;
  return POLYGON_DEFAULT_SIZES[spec?.areaKind] || POLYGON_DEFAULT_SIZES.area;
}

// Fallback outline when there is no canvas to draw on (tests, headless): the
// kind's default rectangle around `at`, or around the next free template drop point.
export function defaultPolygonPoints(template, spec, at, size = defaultPolygonSize(spec)) {
  const anchor =
    at && Number.isFinite(at.x) && Number.isFinite(at.z) ? { x: at.x, z: at.z } : nextTemplateDropPoint(template, { x: 0, z: 0 }, size);
  const center = clampTemplateItemPosition(template, anchor.x, anchor.z);
  return clampPolygonPoints(
    template,
    rectPolygonPoints(size.width, size.depth).map(([dx, dz]) => [center.x + dx, center.z + dz])
  );
}

// Height of the surface a plant stands on: the ground, raised by the slab of
// every planting bed covering the point. The slab rests on the ground under the
// bed anchor (exactly as Terrain renders it), so a bed straddling a terrace edge
// has one slab top everywhere. Used for plant bases, hit proxies and the
// hover / selection rings so they are not hidden inside the opaque slab.
export function surfaceYAt(template, x, z) {
  let y = groundYAt(template, x, z);
  for (const area of template?.plantableAreas || []) {
    if (areaContains(area, x, z)) y = Math.max(y, groundYAt(template, area.x, area.z) + BED_SLAB_HEIGHT);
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
    const fallbackId = `${selection.id || selection.plantId}-${index + 1}`;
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

// Ensure every plant selection carries a group id, coordinates and specimens,
// and that custom plants defined by the design are placeable (legacy designs
// stored custom plants without a matching selection). Group id migration:
// designs saved before "several groups per species" carry no `id`, so the
// first (only) group of a species keeps `id = plantId` — every existing
// selector, scene-signature prefix and specimen id stays the same.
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
      const seeded = { ...plant, id: plant.id || plant.plantId, x, z };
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

// Drop point for a new template item (structure / terrace / bed / exclusion /
// surface) that does not sit on top of an existing item: the same spiral,
// starting at the kind's default anchor with every template item anchor
// treated as occupied. Spacing grows with the footprint (half its longer side, 1–2 m).
export function nextTemplateDropPoint(template, base, footprint) {
  const longest = Math.max(footprint?.width || 0, footprint?.depth || 0, (footprint?.radius || 0) * 2);
  const spacing = Math.min(Math.max(longest / 2, 1), 2);
  const centers = [
    ...(template?.structures || []),
    ...(template?.terraces || []),
    ...(template?.plantableAreas || []),
    ...(template?.exclusionAreas || []),
    ...(template?.surfaces || [])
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

// Look up a template item (terrace / structure / bed / exclusion / surface) by
// kind and id. Shared by the editor mutations, the selection card and the scene.
export function findTemplateItem(template, kind, id) {
  if (!template) return null;
  if (kind === "terrace") return (template.terraces || []).find((item) => item.id === id);
  if (kind === "structure") return (template.structures || []).find((item) => item.id === id);
  if (kind === "area") return (template.plantableAreas || []).find((item) => item.id === id);
  if (kind === "exclusion") return (template.exclusionAreas || []).find((item) => item.id === id);
  if (kind === "surface") return (template.surfaces || []).find((item) => item.id === id);
  return null;
}

function roundCoordinate(value) {
  return Math.round(value * 100) / 100;
}
