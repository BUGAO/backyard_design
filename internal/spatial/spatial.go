package spatial

import (
	"math"

	"backyard-design/internal/domain"
)

func ResolvePosition(template domain.GardenTemplate, x, z float64) domain.SpatialLocation {
	location := domain.SpatialLocation{}
	for _, area := range template.ExclusionAreas {
		if contains(area, x, z) {
			location.FeatureID = area.ID
			break
		}
	}
	for _, area := range template.PlantableAreas {
		if contains(area, x, z) {
			location.ZoneID = area.ZoneID
			break
		}
	}
	return location
}

func contains(area domain.SpatialArea, x, z float64) bool {
	switch area.Shape {
	case "circle":
		return math.Hypot(x-area.X, z-area.Z) <= area.Radius
	default:
		return math.Abs(x-area.X) <= area.Width/2 && math.Abs(z-area.Z) <= area.Depth/2
	}
}
