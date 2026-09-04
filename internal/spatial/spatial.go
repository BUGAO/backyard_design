package spatial

import (
	"fmt"
	"math"

	"backyard-design/internal/domain"
)

// boundaryEpsilon is the slack used when testing a point against an edge
// (scaled by the edge length) and when deciding that vectors are collinear.
const boundaryEpsilon = 1e-9

// Validation limits for polygon areas: MinPolygonArea is in square metres,
// MaxPolygonCoordinate bounds each vertex offset in metres.
const (
	MinPolygonArea       = 0.01
	MaxPolygonCoordinate = 1000.0
)

// ResolvePosition classifies a ground point against the three template lists
// in order: exclusion areas (FeatureID), surfaces (SurfaceID) and plantable
// areas (ZoneID). The lists are independent, so a point can carry all three
// ids at once. Within exclusions and plantable areas the first containing
// area wins. Within surfaces a blocking material (path/paving/deck) wins over
// a walkable one (lawn/gravel) so a path drawn across a lawn still counts;
// otherwise list order decides.
func ResolvePosition(template domain.GardenTemplate, x, z float64) domain.SpatialLocation {
	location := domain.SpatialLocation{}
	for _, area := range template.ExclusionAreas {
		if Contains(area, x, z) {
			location.FeatureID = area.ID
			break
		}
	}
	for _, area := range template.Surfaces {
		if !Contains(area, x, z) {
			continue
		}
		if location.SurfaceID == "" {
			location.SurfaceID = area.ID
		}
		if kind, ok := domain.SurfaceKindByID(area.Surface); ok && kind.BlocksPlanting {
			location.SurfaceID = area.ID
			break
		}
	}
	for _, area := range template.PlantableAreas {
		if Contains(area, x, z) {
			location.ZoneID = area.ZoneID
			break
		}
	}
	return location
}

// Contains reports whether the point lies inside the area, boundary included.
// Polygon vertices are offsets from the anchor (X, Z), so the point is shifted
// into anchor space before the even-odd test.
func Contains(area domain.SpatialArea, x, z float64) bool {
	switch area.Shape {
	case domain.ShapeCircle:
		return math.Hypot(x-area.X, z-area.Z) <= area.Radius
	case domain.ShapePolygon:
		return PointInPolygon(area.Points, x-area.X, z-area.Z)
	default:
		return math.Abs(x-area.X) <= area.Width/2 && math.Abs(z-area.Z) <= area.Depth/2
	}
}

// PointInPolygon is the even-odd ray test with an inclusive boundary. The
// frontend geometry.js mirrors this loop verbatim so both sides agree on edge
// and vertex cases. Fewer than three points contain nothing.
func PointInPolygon(points [][2]float64, px, pz float64) bool {
	n := len(points)
	if n < 3 {
		return false
	}
	inside := false
	for i, j := 0, n-1; i < n; j, i = i, i+1 {
		if onSegment(px, pz, points[i], points[j]) {
			return true
		}
		if (points[i][1] > pz) != (points[j][1] > pz) {
			x := points[i][0] + (pz-points[i][1])*(points[j][0]-points[i][0])/(points[j][1]-points[i][1])
			if px < x {
				inside = !inside
			}
		}
	}
	return inside
}

// onSegment reports whether p lies on segment a-b: inside the edge's bounding
// box (± boundaryEpsilon) with |cross| within boundaryEpsilon scaled by the
// edge length.
func onSegment(px, pz float64, a, b [2]float64) bool {
	if px < math.Min(a[0], b[0])-boundaryEpsilon || px > math.Max(a[0], b[0])+boundaryEpsilon ||
		pz < math.Min(a[1], b[1])-boundaryEpsilon || pz > math.Max(a[1], b[1])+boundaryEpsilon {
		return false
	}
	cross := (b[0]-a[0])*(pz-a[1]) - (b[1]-a[1])*(px-a[0])
	return math.Abs(cross) <= boundaryEpsilon*math.Max(1, math.Hypot(b[0]-a[0], b[1]-a[1]))
}

// PolygonArea returns the unsigned shoelace area of the polygon (0 for fewer
// than three points); winding does not matter.
func PolygonArea(points [][2]float64) float64 {
	if len(points) < 3 {
		return 0
	}
	sum := 0.0
	for i, j := 0, len(points)-1; i < len(points); j, i = i, i+1 {
		sum += points[j][0]*points[i][1] - points[i][0]*points[j][1]
	}
	return math.Abs(sum) / 2
}

// PolygonBounds returns the axis-aligned bounding box of the points (all
// zeros for an empty list).
func PolygonBounds(points [][2]float64) (minX, minZ, maxX, maxZ float64) {
	if len(points) == 0 {
		return 0, 0, 0, 0
	}
	minX, minZ, maxX, maxZ = points[0][0], points[0][1], points[0][0], points[0][1]
	for _, point := range points[1:] {
		minX = math.Min(minX, point[0])
		minZ = math.Min(minZ, point[1])
		maxX = math.Max(maxX, point[0])
		maxZ = math.Max(maxZ, point[1])
	}
	return minX, minZ, maxX, maxZ
}

// IsSimplePolygon reports whether the closed outline never touches or crosses
// itself: non-adjacent edges must not intersect (touching counts) and
// adjacent edges must not fold back along each other. Fewer than three points
// is not a polygon.
func IsSimplePolygon(points [][2]float64) bool {
	n := len(points)
	if n < 3 {
		return false
	}
	for i := 0; i < n; i++ {
		a1, a2 := points[i], points[(i+1)%n]
		for j := i + 1; j < n; j++ {
			b1, b2 := points[j], points[(j+1)%n]
			switch {
			case j == i+1:
				// Edges i and i+1 share the vertex a2 == b1.
				if foldsBack(a2, a1, b2) {
					return false
				}
			case i == 0 && j == n-1:
				// The closing edge shares the vertex a1 == b2 with the first edge.
				if foldsBack(a1, a2, b1) {
					return false
				}
			default:
				if segmentsIntersect(a1, a2, b1, b2) {
					return false
				}
			}
		}
	}
	return true
}

// foldsBack reports whether the two edges leaving shared towards u and v run
// along the same ray, i.e. the outline doubles back on itself.
func foldsBack(shared, u, v [2]float64) bool {
	ux, uz := u[0]-shared[0], u[1]-shared[1]
	vx, vz := v[0]-shared[0], v[1]-shared[1]
	return math.Abs(ux*vz-uz*vx) <= boundaryEpsilon && ux*vx+uz*vz > 0
}

// segmentsIntersect reports whether segments p1-p2 and q1-q2 share any point,
// including endpoints touching and collinear overlap.
func segmentsIntersect(p1, p2, q1, q2 [2]float64) bool {
	d1, d2 := orientation(q1, q2, p1), orientation(q1, q2, p2)
	d3, d4 := orientation(p1, p2, q1), orientation(p1, p2, q2)
	if d1*d2 < 0 && d3*d4 < 0 {
		return true
	}
	return (d1 == 0 && onSegment(p1[0], p1[1], q1, q2)) ||
		(d2 == 0 && onSegment(p2[0], p2[1], q1, q2)) ||
		(d3 == 0 && onSegment(q1[0], q1[1], p1, p2)) ||
		(d4 == 0 && onSegment(q2[0], q2[1], p1, p2))
}

// orientation returns -1, 0 or 1 for the turn a→b→c (0 when collinear within
// boundaryEpsilon).
func orientation(a, b, c [2]float64) int {
	cross := (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])
	switch {
	case cross > boundaryEpsilon:
		return 1
	case cross < -boundaryEpsilon:
		return -1
	default:
		return 0
	}
}

// Footprint returns the axis-aligned width (along X) and depth (along Z) of an
// area: the rectangle's sides, the circle's diameter, or the polygon's
// bounding box.
func Footprint(area domain.SpatialArea) (width, depth float64) {
	switch area.Shape {
	case domain.ShapeCircle:
		return area.Radius * 2, area.Radius * 2
	case domain.ShapePolygon:
		minX, minZ, maxX, maxZ := PolygonBounds(area.Points)
		return maxX - minX, maxZ - minZ
	default:
		return area.Width, area.Depth
	}
}

// AreaM2 returns the area's surface in square metres.
func AreaM2(area domain.SpatialArea) float64 {
	switch area.Shape {
	case domain.ShapeCircle:
		return math.Pi * area.Radius * area.Radius
	case domain.ShapePolygon:
		return PolygonArea(area.Points)
	default:
		return area.Width * area.Depth
	}
}

// ValidateTemplate checks every area in the template's three lists and
// returns the first problem as a Chinese message suitable for a 400 reply. It
// never rewrites or normalises the template: the frontend owns anchoring.
func ValidateTemplate(template domain.GardenTemplate) error {
	for _, area := range template.PlantableAreas {
		if err := ValidateArea("plantableAreas", area); err != nil {
			return err
		}
	}
	for _, area := range template.ExclusionAreas {
		if err := ValidateArea("exclusionAreas", area); err != nil {
			return err
		}
	}
	for _, area := range template.Surfaces {
		if err := ValidateArea("surfaces", area); err != nil {
			return err
		}
	}
	return nil
}

// ValidateArea checks one area. list names the template list it belongs to
// ("plantableAreas", "exclusionAreas" or "surfaces"); surfaces must also
// carry a known material.
func ValidateArea(list string, area domain.SpatialArea) error {
	name := area.Name
	if name == "" {
		name = area.ID
	}
	switch area.Shape {
	case "", domain.ShapeRectangle, domain.ShapeCircle:
	case domain.ShapePolygon:
		if err := validatePolygon(name, area.Points); err != nil {
			return err
		}
	default:
		return fmt.Errorf("区域「%s」的形状「%s」无效", name, area.Shape)
	}
	if list == "surfaces" {
		if _, ok := domain.SurfaceKindByID(area.Surface); !ok {
			return fmt.Errorf("表面「%s」的类型「%s」无效", name, area.Surface)
		}
	}
	return nil
}

// validatePolygon enforces the polygon contract: 3..64 finite vertices within
// ±MaxPolygonCoordinate, no repeated neighbours, a simple outline and at least
// MinPolygonArea of surface. Simplicity is checked before area because a
// self-intersecting outline has no meaningful area.
func validatePolygon(name string, points [][2]float64) error {
	if len(points) < domain.MinPolygonPoints {
		return fmt.Errorf("多边形「%s」至少需要 %d 个顶点", name, domain.MinPolygonPoints)
	}
	if len(points) > domain.MaxPolygonPoints {
		return fmt.Errorf("多边形「%s」最多只能有 %d 个顶点", name, domain.MaxPolygonPoints)
	}
	for _, point := range points {
		for _, value := range point {
			if math.IsNaN(value) || math.IsInf(value, 0) || math.Abs(value) > MaxPolygonCoordinate {
				return fmt.Errorf("多边形「%s」的顶点坐标超出范围", name)
			}
		}
	}
	for i := range points {
		if points[i] == points[(i+1)%len(points)] {
			return fmt.Errorf("多边形「%s」有重复的相邻顶点", name)
		}
	}
	if !IsSimplePolygon(points) {
		return fmt.Errorf("多边形「%s」的边不能相交", name)
	}
	if PolygonArea(points) < MinPolygonArea {
		return fmt.Errorf("多边形「%s」的面积不能小于 %.2f 平方米", name, MinPolygonArea)
	}
	return nil
}
