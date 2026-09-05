package spatial

import (
	"math"
	"strings"
	"testing"

	"backyard-design/internal/catalog"
	"backyard-design/internal/domain"
)

var (
	// square is the 2×2 square centred on the origin.
	square = [][2]float64{{-1, -1}, {1, -1}, {1, 1}, {-1, 1}}
	// uShape is a 4×3 block with a 2×2 notch cut from its top edge (area 12 − 4 = 8).
	uShape = [][2]float64{{0, 0}, {4, 0}, {4, 3}, {3, 3}, {3, 1}, {1, 1}, {1, 3}, {0, 3}}
	bowTie = [][2]float64{{0, 0}, {2, 2}, {2, 0}, {0, 2}}
)

func TestResolvePositionClassifiesPlantableAndExcludedAreas(t *testing.T) {
	template := catalog.DefaultGardenTemplate()

	if got := ResolvePosition(template, -3.2, -0.5).ZoneID; got != "sunny-side-beds" {
		t.Fatalf("expected sunny side beds, got %q", got)
	}
	// The central stairs are a path surface now, not an exclusion area.
	stairs := ResolvePosition(template, 0, 0.8)
	if stairs.SurfaceID != "stair-path" {
		t.Fatalf("expected stair path surface, got %#v", stairs)
	}
	if stairs.FeatureID != "" {
		t.Fatalf("expected no exclusion feature on the stair path, got %#v", stairs)
	}
	if stairs.ZoneID != "retaining-wall-edge" {
		t.Fatalf("expected the stair path to overlap the wall bed zone, got %#v", stairs)
	}
	if got := ResolvePosition(template, 0, -2).FeatureID; got != "plum-root-zone" {
		t.Fatalf("expected plum root exclusion, got %q", got)
	}
}

func TestResolvePositionClassifiesEachListIndependently(t *testing.T) {
	template := domain.GardenTemplate{
		PlantableAreas: []domain.SpatialArea{{ID: "bed", ZoneID: "zone-a", Shape: "rectangle", X: 0, Z: 0, Width: 6, Depth: 6}},
		ExclusionAreas: []domain.SpatialArea{{ID: "root", Shape: "circle", X: 0, Z: 0, Radius: 1}},
		Surfaces: []domain.SpatialArea{
			{ID: "lawn-1", Surface: "lawn", Shape: "rectangle", X: 0, Z: 0, Width: 4, Depth: 4},
			{ID: "path-1", Surface: "path", Shape: "polygon", X: 0, Z: 0, Points: square},
		},
	}
	all := ResolvePosition(template, 0.5, 0.5)
	if all.FeatureID != "root" || all.SurfaceID != "path-1" || all.ZoneID != "zone-a" {
		t.Fatalf("expected exclusion, blocking surface and zone together, got %#v", all)
	}
	lawnOnly := ResolvePosition(template, 1.5, 1.5)
	if lawnOnly.FeatureID != "" || lawnOnly.SurfaceID != "lawn-1" || lawnOnly.ZoneID != "zone-a" {
		t.Fatalf("expected the lawn outside the path and root zone, got %#v", lawnOnly)
	}
	bare := ResolvePosition(template, 2.9, 2.9)
	if bare.FeatureID != "" || bare.SurfaceID != "" || bare.ZoneID != "zone-a" {
		t.Fatalf("expected only the bed at the corner, got %#v", bare)
	}
	if got := ResolvePosition(template, 5, 5); got != (domain.SpatialLocation{}) {
		t.Fatalf("expected nothing outside every list, got %#v", got)
	}
}

func TestPointInPolygonSquareBoundaryAndOutside(t *testing.T) {
	cases := []struct {
		x, z float64
		want bool
	}{
		{0, 0, true},
		{0.999, -0.999, true},
		{1, 0, true},    // on the east edge
		{1, 1, true},    // on a vertex
		{-1, 0.5, true}, // on the west edge
		{0, -1, true},   // on the south edge
		{1.0001, 0, false},
		{0, 1.0001, false},
		{-1.0001, -1.0001, false},
		{2, 2, false},
	}
	for _, c := range cases {
		if got := PointInPolygon(square, c.x, c.z); got != c.want {
			t.Fatalf("PointInPolygon(square, %v, %v) = %v, want %v", c.x, c.z, got, c.want)
		}
	}
	if PointInPolygon(square[:2], 0, 0) {
		t.Fatal("expected fewer than three points to contain nothing")
	}
}

func TestPointInPolygonConcaveShape(t *testing.T) {
	cases := []struct {
		x, z float64
		want bool
	}{
		{2, 2, false},  // inside the notch
		{2, 3, false},  // the notch mouth is open
		{0.5, 2, true}, // west arm
		{3.5, 2, true}, // east arm
		{2, 0.5, true}, // the base below the notch
		{2, 1, true},   // on the notch floor edge
		{1, 2, true},   // on the inner edge of the west arm
		{5, 1, false},
		{-0.001, 1, false},
	}
	for _, c := range cases {
		if got := PointInPolygon(uShape, c.x, c.z); got != c.want {
			t.Fatalf("PointInPolygon(uShape, %v, %v) = %v, want %v", c.x, c.z, got, c.want)
		}
	}
}

func TestContainsPolygonUsesAnchorRelativePoints(t *testing.T) {
	area := domain.SpatialArea{ID: "poly", Shape: domain.ShapePolygon, X: 10, Z: 5, Points: square}
	if !Contains(area, 10.5, 5.5) {
		t.Fatal("expected the point near the anchor to be inside")
	}
	if !Contains(area, 11, 5) {
		t.Fatal("expected the shifted east edge to count as inside")
	}
	if Contains(area, 11.0001, 5) || Contains(area, 0.5, 0.5) {
		t.Fatal("expected points outside the shifted polygon to be rejected")
	}
	if Contains(domain.SpatialArea{Shape: domain.ShapePolygon, Points: square[:2]}, 0, 0) {
		t.Fatal("expected a degenerate polygon to contain nothing")
	}
	if !Contains(domain.SpatialArea{Shape: domain.ShapeCircle, X: 1, Z: 1, Radius: 0.5}, 1.5, 1) {
		t.Fatal("expected the circle boundary to count as inside")
	}
	if !Contains(domain.SpatialArea{X: 1, Z: 1, Width: 2, Depth: 2}, 2, 2) {
		t.Fatal("expected an empty shape to behave as a rectangle")
	}
}

func TestIsSimplePolygonRejectsSelfTouchingOutlines(t *testing.T) {
	if !IsSimplePolygon(square) || !IsSimplePolygon(uShape) {
		t.Fatal("expected the square and the U shape to be simple")
	}
	if !IsSimplePolygon(catalog.DefaultGardenTemplate().Surfaces[0].Points) {
		t.Fatal("expected the builtin stair path hexagon to be simple")
	}
	if IsSimplePolygon(bowTie) {
		t.Fatal("expected the bow tie to self-intersect")
	}
	if IsSimplePolygon([][2]float64{{0, 0}, {4, 0}, {4, 2}, {2, 0}, {0, 2}}) {
		t.Fatal("expected a vertex resting on a non-adjacent edge to be rejected")
	}
	if IsSimplePolygon([][2]float64{{0, 0}, {2, 0}, {1, 0}, {1, 1}}) {
		t.Fatal("expected adjacent edges folding back along the same line to be rejected")
	}
	if IsSimplePolygon([][2]float64{{0, 0}, {1, 0}, {2, 0}}) {
		t.Fatal("expected a collinear triangle to be rejected")
	}
	if IsSimplePolygon(square[:2]) {
		t.Fatal("expected fewer than three points to be rejected")
	}
}

func TestPolygonAreaBoundsAndFootprint(t *testing.T) {
	if got := PolygonArea(uShape); got != 8 {
		t.Fatalf("expected the U shape to measure 8 m², got %v", got)
	}
	if got := PolygonArea(square); got != 4 {
		t.Fatalf("expected the square to measure 4 m², got %v", got)
	}
	reversed := [][2]float64{{-1, 1}, {1, 1}, {1, -1}, {-1, -1}}
	if got := PolygonArea(reversed); got != 4 {
		t.Fatalf("expected winding not to change the area, got %v", got)
	}
	if got := PolygonArea(square[:2]); got != 0 {
		t.Fatalf("expected a degenerate polygon to have no area, got %v", got)
	}
	minX, minZ, maxX, maxZ := PolygonBounds(uShape)
	if minX != 0 || minZ != 0 || maxX != 4 || maxZ != 3 {
		t.Fatalf("expected U bounds 0,0..4,3, got %v,%v..%v,%v", minX, minZ, maxX, maxZ)
	}
	if minX, minZ, maxX, maxZ = PolygonBounds(nil); minX != 0 || minZ != 0 || maxX != 0 || maxZ != 0 {
		t.Fatalf("expected empty bounds to be zero, got %v,%v..%v,%v", minX, minZ, maxX, maxZ)
	}

	stairs := catalog.DefaultGardenTemplate().Surfaces[0]
	minX, minZ, maxX, maxZ = PolygonBounds(stairs.Points)
	if minX != -0.95 || minZ != -1.15 || maxX != 0.95 || maxZ != 1.15 {
		t.Fatalf("expected the stair path to span the old rectangle, got %v,%v..%v,%v", minX, minZ, maxX, maxZ)
	}
	width, depth := Footprint(stairs)
	if math.Abs(width-1.9) > 1e-9 || math.Abs(depth-2.3) > 1e-9 {
		t.Fatalf("expected a 1.9 × 2.3 footprint, got %v × %v", width, depth)
	}
	if got := AreaM2(stairs); math.Abs(got-4.31) > 1e-9 {
		t.Fatalf("expected the chamfered hexagon to measure 4.31 m², got %v", got)
	}
	if width, depth = Footprint(domain.SpatialArea{Shape: "circle", Radius: 1.5}); width != 3 || depth != 3 {
		t.Fatalf("expected the circle footprint to be its diameter, got %v × %v", width, depth)
	}
	if got := AreaM2(domain.SpatialArea{Shape: "rectangle", Width: 2, Depth: 3}); got != 6 {
		t.Fatalf("expected 6 m² for the rectangle, got %v", got)
	}
	if got := AreaM2(domain.SpatialArea{Shape: "circle", Radius: 1}); math.Abs(got-math.Pi) > 1e-12 {
		t.Fatalf("expected π m² for the unit circle, got %v", got)
	}
}

func TestValidateTemplateRejectsBadPolygonsAndUnknownSurfaces(t *testing.T) {
	if err := ValidateTemplate(catalog.DefaultGardenTemplate()); err != nil {
		t.Fatalf("expected the builtin template to validate, got %v", err)
	}
	valid := domain.GardenTemplate{
		PlantableAreas: []domain.SpatialArea{{ID: "bed", ZoneID: "z", Name: "多边形床", Shape: "polygon", X: 1, Z: 1, Points: uShape}},
		ExclusionAreas: []domain.SpatialArea{{ID: "root", Name: "根区", Shape: "circle", Radius: 0.5}},
		Surfaces:       []domain.SpatialArea{{ID: "lawn", Name: "草坪", Shape: "rectangle", Width: 2, Depth: 2, Surface: "lawn"}},
	}
	if err := ValidateTemplate(valid); err != nil {
		t.Fatalf("expected a well-formed polygon template to validate, got %v", err)
	}

	polygon := func(points [][2]float64) domain.GardenTemplate {
		return domain.GardenTemplate{PlantableAreas: []domain.SpatialArea{{ID: "bed", Name: "床", Shape: "polygon", Points: points}}}
	}
	cases := []struct {
		name     string
		template domain.GardenTemplate
		fragment string
	}{
		{"two points", polygon(square[:2]), "至少需要 3 个顶点"},
		{"bow tie", polygon(bowTie), "边不能相交"},
		{"too many points", polygon(regularPolygon(65)), "最多只能有 64 个顶点"},
		{"tiny area", polygon([][2]float64{{0, 0}, {0.05, 0}, {0, 0.05}}), "面积"},
		{"duplicate neighbour", polygon([][2]float64{{0, 0}, {1, 0}, {1, 0}, {0, 1}}), "重复的相邻顶点"},
		{"closing duplicate", polygon([][2]float64{{0, 0}, {1, 0}, {0, 1}, {0, 0}}), "重复的相邻顶点"},
		{"coordinate out of range", polygon([][2]float64{{0, 0}, {5000, 0}, {0, 1}}), "超出范围"},
		{"unknown shape", domain.GardenTemplate{ExclusionAreas: []domain.SpatialArea{{ID: "x", Name: "怪形", Shape: "hexagon"}}}, "形状"},
		{"unknown surface kind", domain.GardenTemplate{Surfaces: []domain.SpatialArea{{ID: "s", Name: "沥青", Shape: "rectangle", Width: 1, Depth: 1, Surface: "asphalt"}}}, "类型"},
		{"surface without kind", domain.GardenTemplate{Surfaces: []domain.SpatialArea{{ID: "s", Shape: "polygon", Points: square}}}, "类型"},
	}
	for _, c := range cases {
		err := ValidateTemplate(c.template)
		if err == nil {
			t.Fatalf("%s: expected a validation error", c.name)
		}
		if !strings.Contains(err.Error(), c.fragment) {
			t.Fatalf("%s: expected error mentioning %q, got %q", c.name, c.fragment, err.Error())
		}
	}
	if err := ValidateArea("surfaces", domain.SpatialArea{ID: "s", Shape: "polygon", Surface: "deck", Points: regularPolygon(64)}); err != nil {
		t.Fatalf("expected 64 points to be accepted, got %v", err)
	}
}

func regularPolygon(count int) [][2]float64 {
	points := make([][2]float64, count)
	for i := range points {
		angle := 2 * math.Pi * float64(i) / float64(count)
		points[i] = [2]float64{math.Cos(angle), math.Sin(angle)}
	}
	return points
}
