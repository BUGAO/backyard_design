package rules

import (
	"fmt"
	"math"

	"backyard-design/internal/domain"
	"backyard-design/internal/spatial"
)

type specimenRef struct {
	plant    domain.PlantProfile
	plantID  string
	specimen domain.PlantSpecimen
}

func Evaluate(state domain.DesignState, plants []domain.PlantProfile, template domain.GardenTemplate) domain.RuleEvaluation {
	plantByID := make(map[string]domain.PlantProfile)
	for _, plant := range plants {
		plantByID[plant.ID] = plant
	}
	zoneByID := make(map[string]domain.GardenZone)
	for _, zone := range template.Zones {
		zoneByID[zone.ID] = zone
	}

	result := domain.RuleEvaluation{OverallScore: 100, CategoryScores: map[string]int{
		"lightFit": 100, "waterFit": 100, "soilFit": 100, "seasonalInterest": 100, "maintenance": 100, "structureLayering": 100,
	}}
	enabledPlantCount, highMaintenanceUnits, winterStructureUnits := 0, 0, 0
	monthCoverage := make(map[int]bool)
	var specimens []specimenRef

	for _, selection := range state.Plants {
		if !selection.Enabled || selection.Count <= 0 {
			continue
		}
		enabledPlantCount += selection.Count
		plant, ok := plantByID[selection.PlantID]
		if !ok {
			result.SoftSuggestions = append(result.SoftSuggestions, message("unknown_plant", "soft", fmt.Sprintf("Plant %s is not in the catalog, so rules cannot fully evaluate it.", selection.PlantID), selection.PlantID, "", ""))
			continue
		}
		if plant.Maintenance == "high" {
			highMaintenanceUnits += selection.Count
		}
		if plant.ID == "evergreen" {
			winterStructureUnits += selection.Count
		}
		for _, month := range plant.InterestMonths {
			monthCoverage[month] = true
		}

		for _, specimen := range effectiveSpecimens(selection) {
			legacyUnpositioned := len(selection.Specimens) == 0 && selection.X == 0 && selection.Z == 0
			location := domain.SpatialLocation{}
			if !legacyUnpositioned {
				location = spatial.ResolvePosition(template, specimen.X, specimen.Z)
			}
			zoneID := location.ZoneID
			if legacyUnpositioned {
				zoneID = selection.ZoneID
			}
			if location.FeatureID != "" {
				code, text := exclusionMessage(location.FeatureID, plant.CommonName)
				result.HardWarnings = append(result.HardWarnings, message(code, "hard", text, selection.PlantID, specimen.ID, location.FeatureID))
			}
			zone, zoneKnown := zoneByID[zoneID]
			if !zoneKnown {
				result.HardWarnings = append(result.HardWarnings, message("outside_plantable_area", "hard", fmt.Sprintf("%s is outside a defined planting zone.", plant.CommonName), selection.PlantID, specimen.ID, ""))
				result.CategoryScores["structureLayering"] -= 20
			} else {
				if !contains(plant.SuitableZones, zoneID) || !lightCompatible(plant.Light, zone.Light) {
					result.HardWarnings = append(result.HardWarnings, message("light_mismatch", "hard", fmt.Sprintf("%s prefers %s but this location resolves to %s (%s).", plant.CommonName, plant.Light, zone.Name, zone.Light), selection.PlantID, specimen.ID, ""))
					result.CategoryScores["lightFit"] -= 25
				}
				if !waterCompatible(plant.Water, zone.Water) {
					result.SoftSuggestions = append(result.SoftSuggestions, message("water_grouping", "soft", fmt.Sprintf("%s has %s water needs; check irrigation grouping in %s.", plant.CommonName, plant.Water, zone.Name), selection.PlantID, specimen.ID, ""))
					result.CategoryScores["waterFit"] -= 12
				}
				if !phCompatible(plant.PH, zone.PH) {
					result.SoftSuggestions = append(result.SoftSuggestions, message("ph_mismatch", "soft", fmt.Sprintf("%s prefers %s pH; amend soil carefully in %s.", plant.CommonName, plant.PH, zone.Name), selection.PlantID, specimen.ID, ""))
					result.CategoryScores["soilFit"] -= 12
				}
			}
			specimens = append(specimens, specimenRef{plant: plant, plantID: selection.PlantID, specimen: specimen})
		}
	}

	for i := range specimens {
		for j := i + 1; j < len(specimens); j++ {
			left, right := specimens[i], specimens[j]
			if math.Hypot(left.specimen.X-right.specimen.X, left.specimen.Z-right.specimen.Z) < (left.plant.MatureSpreadM+right.plant.MatureSpreadM)/2 {
				result.HardWarnings = append(result.HardWarnings, domain.RuleMessage{Code: "mature_spread_overlap", Severity: "hard", Message: fmt.Sprintf("%s and %s overlap at mature spread; increase their spacing.", left.plant.CommonName, right.plant.CommonName), RelatedPlantIDs: []string{left.plantID, right.plantID}, RelatedSpecimenIDs: []string{left.specimen.ID, right.specimen.ID}})
				result.CategoryScores["structureLayering"] -= 15
			}
		}
	}

	if winterStructureUnits < 4 {
		result.SoftSuggestions = append(result.SoftSuggestions, message("winter_structure", "soft", "Add more evergreen structure so the garden does not collapse visually in winter.", "", "", ""))
		result.CategoryScores["structureLayering"] -= 18
	}
	if highMaintenanceUnits > enabledPlantCount/3 && enabledPlantCount > 0 {
		result.SoftSuggestions = append(result.SoftSuggestions, message("maintenance_load", "soft", "High-maintenance plants dominate the design; reserve extra time for pruning, feeding, and disease checks.", "", "", ""))
		result.CategoryScores["maintenance"] -= 18
	}
	if len(monthCoverage) < 8 {
		result.SoftSuggestions = append(result.SoftSuggestions, message("seasonal_gap", "soft", "Seasonal interest is concentrated; add foliage, grasses, or evergreens for broader coverage.", "", "", ""))
		result.CategoryScores["seasonalInterest"] -= 22
	}
	for key, score := range result.CategoryScores {
		result.CategoryScores[key] = clamp(score, 0, 100)
	}
	result.OverallScore = clamp((result.CategoryScores["lightFit"]+result.CategoryScores["waterFit"]+result.CategoryScores["soilFit"]+result.CategoryScores["seasonalInterest"]+result.CategoryScores["maintenance"]+result.CategoryScores["structureLayering"])/6-(len(result.HardWarnings)*8), 0, 100)
	if len(result.HardWarnings) == 0 {
		result.Summary = "The design is broadly garden-ready: plant placements fit the fixed backyard zones, with useful seasonal structure and manageable maintenance."
	} else {
		result.Summary = "The design needs adjustment before planting: resolve hard placement warnings first, then tune water, soil, and seasonal coverage."
	}
	return result
}

func effectiveSpecimens(selection domain.PlantSelection) []domain.PlantSpecimen {
	if len(selection.Specimens) > 0 {
		return selection.Specimens
	}
	return []domain.PlantSpecimen{{ID: selection.PlantID + "-cluster", X: selection.X, Z: selection.Z}}
}

func exclusionMessage(featureID, plantName string) (string, string) {
	switch featureID {
	case "stair-path":
		return "path_clearance", fmt.Sprintf("%s blocks the central stair and landing clearance.", plantName)
	case "plum-root-zone":
		return "root_zone_conflict", fmt.Sprintf("%s is inside the plum tree root protection zone.", plantName)
	case "retaining-wall-setback":
		return "wall_setback", fmt.Sprintf("%s is too close to the retaining wall edge.", plantName)
	default:
		return "spatial_conflict", fmt.Sprintf("%s conflicts with a protected site feature.", plantName)
	}
}

func message(code, severity, text, plantID, specimenID, featureID string) domain.RuleMessage {
	value := domain.RuleMessage{Code: code, Severity: severity, Message: text}
	if plantID != "" {
		value.RelatedPlantIDs = []string{plantID}
	}
	if specimenID != "" {
		value.RelatedSpecimenIDs = []string{specimenID}
	}
	if featureID != "" {
		value.RelatedFeatureIDs = []string{featureID}
	}
	return value
}

func contains(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}
func lightCompatible(plant, zone string) bool {
	return plant == zone || plant == "partial-sun" && (zone == "full-sun" || zone == "partial-shade") || plant == "partial-shade" && zone == "partial-sun" || plant == "full-sun" && zone == "partial-sun"
}
func waterCompatible(plant, zone string) bool {
	return plant == zone || plant == "medium" && (zone == "moist" || zone == "dry-medium") || plant == "dry-medium" && zone == "medium"
}
func phCompatible(plant, zone string) bool {
	return plant == zone || plant == "neutral" && zone == "slightly-acidic" || plant == "slightly-acidic" && zone == "neutral"
}
func clamp(value, min, max int) int {
	if value < min {
		return min
	}
	if value > max {
		return max
	}
	return value
}
