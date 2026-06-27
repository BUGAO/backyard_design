package rules

import (
	"fmt"

	"backyard-design/internal/domain"
)

func Evaluate(state domain.DesignState, plants []domain.PlantProfile, template domain.GardenTemplate) domain.RuleEvaluation {
	plantByID := make(map[string]domain.PlantProfile)
	for _, plant := range plants {
		plantByID[plant.ID] = plant
	}
	zoneByID := make(map[string]domain.GardenZone)
	for _, zone := range template.Zones {
		zoneByID[zone.ID] = zone
	}

	result := domain.RuleEvaluation{
		OverallScore: 100,
		CategoryScores: map[string]int{
			"lightFit":         100,
			"waterFit":         100,
			"seasonalInterest": 100,
			"maintenance":      100,
			"structureLayering": 100,
		},
	}

	enabledPlantCount := 0
	highMaintenanceUnits := 0
	winterStructureUnits := 0
	monthCoverage := make(map[int]bool)

	for _, selection := range state.Plants {
		if !selection.Enabled || selection.Count <= 0 {
			continue
		}
		enabledPlantCount += selection.Count
		plant, ok := plantByID[selection.PlantID]
		if !ok {
			result.SoftSuggestions = append(result.SoftSuggestions, domain.RuleMessage{Code: "unknown_plant", Severity: "soft", Message: fmt.Sprintf("Plant %s is not in the catalog, so rules cannot fully evaluate it.", selection.PlantID)})
			continue
		}
		zone, ok := zoneByID[selection.ZoneID]
		if !ok {
			result.HardWarnings = append(result.HardWarnings, domain.RuleMessage{Code: "unknown_zone", Severity: "hard", Message: fmt.Sprintf("%s is assigned to an unknown zone.", plant.CommonName)})
			result.CategoryScores["structureLayering"] -= 20
			continue
		}
		if !contains(plant.SuitableZones, selection.ZoneID) || !lightCompatible(plant.Light, zone.Light) {
			result.HardWarnings = append(result.HardWarnings, domain.RuleMessage{Code: "light_mismatch", Severity: "hard", Message: fmt.Sprintf("%s prefers %s but is placed in %s (%s).", plant.CommonName, plant.Light, zone.Name, zone.Light)})
			result.CategoryScores["lightFit"] -= 25
		}
		if !waterCompatible(plant.Water, zone.Water) {
			result.SoftSuggestions = append(result.SoftSuggestions, domain.RuleMessage{Code: "water_grouping", Severity: "soft", Message: fmt.Sprintf("%s has %s water needs; check irrigation grouping in %s.", plant.CommonName, plant.Water, zone.Name)})
			result.CategoryScores["waterFit"] -= 12
		}
		if !phCompatible(plant.PH, zone.PH) {
			result.SoftSuggestions = append(result.SoftSuggestions, domain.RuleMessage{Code: "ph_mismatch", Severity: "soft", Message: fmt.Sprintf("%s prefers %s pH; amend soil carefully in %s.", plant.CommonName, plant.PH, zone.Name)})
			result.CategoryScores["waterFit"] -= 6
		}
		if selection.ZoneID == "stair-clearance" && (plant.HeightClass == "medium" || plant.HeightClass == "tall") {
			result.HardWarnings = append(result.HardWarnings, domain.RuleMessage{Code: "path_clearance", Severity: "hard", Message: fmt.Sprintf("%s is too large for the stair clearance zone.", plant.CommonName)})
			result.CategoryScores["structureLayering"] -= 25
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
	}

	if winterStructureUnits < 4 {
		result.SoftSuggestions = append(result.SoftSuggestions, domain.RuleMessage{Code: "winter_structure", Severity: "soft", Message: "Add more evergreen structure so the garden does not collapse visually in winter."})
		result.CategoryScores["structureLayering"] -= 18
	}
	if highMaintenanceUnits > enabledPlantCount/3 && enabledPlantCount > 0 {
		result.SoftSuggestions = append(result.SoftSuggestions, domain.RuleMessage{Code: "maintenance_load", Severity: "soft", Message: "High-maintenance plants dominate the design; reserve extra time for pruning, feeding, and disease checks."})
		result.CategoryScores["maintenance"] -= 18
	}
	if len(monthCoverage) < 8 {
		result.SoftSuggestions = append(result.SoftSuggestions, domain.RuleMessage{Code: "seasonal_gap", Severity: "soft", Message: "Seasonal interest is concentrated; add foliage, grasses, or evergreens for broader coverage."})
		result.CategoryScores["seasonalInterest"] -= 22
	}

	for key, score := range result.CategoryScores {
		result.CategoryScores[key] = clamp(score, 0, 100)
	}
	result.OverallScore = clamp((result.CategoryScores["lightFit"]+result.CategoryScores["waterFit"]+result.CategoryScores["seasonalInterest"]+result.CategoryScores["maintenance"]+result.CategoryScores["structureLayering"])/5-(len(result.HardWarnings)*8), 0, 100)
	if len(result.HardWarnings) == 0 {
		result.Summary = "The design is broadly garden-ready: plant placements fit the fixed backyard zones, with useful seasonal structure and manageable maintenance."
	} else {
		result.Summary = "The design needs adjustment before planting: resolve hard placement warnings first, then tune water, pH, and seasonal coverage."
	}
	return result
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
	if plant == zone {
		return true
	}
	return plant == "partial-sun" && (zone == "full-sun" || zone == "partial-shade") ||
		plant == "partial-shade" && zone == "partial-sun" ||
		plant == "full-sun" && zone == "partial-sun"
}

func waterCompatible(plant, zone string) bool {
	if plant == zone {
		return true
	}
	return plant == "medium" && (zone == "moist" || zone == "dry-medium") ||
		plant == "dry-medium" && zone == "medium"
}

func phCompatible(plant, zone string) bool {
	if plant == zone {
		return true
	}
	return plant == "neutral" && zone == "slightly-acidic" ||
		plant == "slightly-acidic" && zone == "neutral"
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
