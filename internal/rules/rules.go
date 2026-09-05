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
	plantByID := domain.MergedProfiles(state, plants)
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
			result.SoftSuggestions = append(result.SoftSuggestions, message("unknown_plant", "soft", fmt.Sprintf("植物 %s 不在植物库中，无法完整评估其习性。", selection.PlantID), selection.PlantID, "", ""))
			continue
		}
		if plant.Maintenance == "high" {
			highMaintenanceUnits += selection.Count
		}
		if plant.Evergreen {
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
				code, text := exclusionMessage(template, location.FeatureID, plant.CommonName)
				result.HardWarnings = append(result.HardWarnings, message(code, "hard", text, selection.PlantID, specimen.ID, location.FeatureID))
			}
			// A custom template saved before surfaces existed may still carry the
			// builtin stairs as an exclusion with the same id as the path surface:
			// the exclusion branch already reported it, do not warn twice.
			if location.SurfaceID != "" && location.SurfaceID != location.FeatureID {
				if area, kind, ok := surfaceFor(template, location.SurfaceID); ok && kind.BlocksPlanting {
					code, text := surfaceMessage(area, kind, plant.CommonName)
					result.HardWarnings = append(result.HardWarnings, message(code, "hard", text, selection.PlantID, specimen.ID, area.ID))
				}
			}
			zone, zoneKnown := zoneByID[zoneID]
			if !zoneKnown {
				result.HardWarnings = append(result.HardWarnings, message("outside_plantable_area", "hard", fmt.Sprintf("%s 落在种植床之外。", plant.CommonName), selection.PlantID, specimen.ID, ""))
				result.CategoryScores["structureLayering"] -= 20
			} else {
				if !lightCompatible(plant.Light, zone.Light) {
					result.HardWarnings = append(result.HardWarnings, message("light_mismatch", "hard", fmt.Sprintf("%s 需要%s，但当前位置属于「%s」（%s）。", plant.CommonName, lightLabel(plant.Light), zone.Name, lightLabel(zone.Light)), selection.PlantID, specimen.ID, ""))
					result.CategoryScores["lightFit"] -= 25
				}
				if !waterCompatible(plant.Water, zone.Water) {
					result.SoftSuggestions = append(result.SoftSuggestions, message("water_grouping", "soft", fmt.Sprintf("%s 的需水量为%s，与「%s」的供水条件不匹配，检查灌溉分组。", plant.CommonName, waterLabel(plant.Water), zone.Name), selection.PlantID, specimen.ID, ""))
					result.CategoryScores["waterFit"] -= 12
				}
				if !phCompatible(plant.PH, zone.PH) {
					result.SoftSuggestions = append(result.SoftSuggestions, message("ph_mismatch", "soft", fmt.Sprintf("%s 偏好%s土壤，在「%s」种植需谨慎改良土壤。", plant.CommonName, phLabel(plant.PH), zone.Name), selection.PlantID, specimen.ID, ""))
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
				result.HardWarnings = append(result.HardWarnings, domain.RuleMessage{Code: "mature_spread_overlap", Severity: "hard", Message: fmt.Sprintf("%s 与 %s 的成年冠幅将互相重叠，请加大株距。", left.plant.CommonName, right.plant.CommonName), RelatedPlantIDs: []string{left.plantID, right.plantID}, RelatedSpecimenIDs: []string{left.specimen.ID, right.specimen.ID}})
				result.CategoryScores["structureLayering"] -= 15
			}
		}
	}

	if winterStructureUnits < 4 {
		result.SoftSuggestions = append(result.SoftSuggestions, message("winter_structure", "soft", "常绿骨架不足，冬季花园会显得空洞，建议增加常绿植物。", "", "", ""))
		result.CategoryScores["structureLayering"] -= 18
	}
	if highMaintenanceUnits > enabledPlantCount/3 && enabledPlantCount > 0 {
		result.SoftSuggestions = append(result.SoftSuggestions, message("maintenance_load", "soft", "高维护植物占比过高，需预留额外时间修剪、施肥和防病。", "", "", ""))
		result.CategoryScores["maintenance"] -= 18
	}
	if len(monthCoverage) < 8 {
		result.SoftSuggestions = append(result.SoftSuggestions, message("seasonal_gap", "soft", "观赏期过于集中，建议补充观叶植物、观赏草或常绿植物拉长季相。", "", "", ""))
		result.CategoryScores["seasonalInterest"] -= 22
	}
	for key, score := range result.CategoryScores {
		result.CategoryScores[key] = clamp(score, 0, 100)
	}
	result.OverallScore = clamp((result.CategoryScores["lightFit"]+result.CategoryScores["waterFit"]+result.CategoryScores["soilFit"]+result.CategoryScores["seasonalInterest"]+result.CategoryScores["maintenance"]+result.CategoryScores["structureLayering"])/6-(len(result.HardWarnings)*8), 0, 100)
	if len(result.HardWarnings) == 0 {
		result.Summary = "设计基本达到可落地状态：植物位置与分区条件匹配，季相结构和维护量均可控。"
	} else {
		result.Summary = "设计尚需调整：请先解决硬性位置警告，再优化水分、土壤与季相覆盖。"
	}
	return result
}

// effectiveSpecimens returns the group's specimens, falling back to one
// specimen at the group centre for legacy selections; the fallback id is
// keyed by the group id (PlantID for designs saved before group ids) so two
// groups of one species never share a specimen id.
func effectiveSpecimens(selection domain.PlantSelection) []domain.PlantSpecimen {
	if len(selection.Specimens) > 0 {
		return selection.Specimens
	}
	groupID := selection.ID
	if groupID == "" {
		groupID = selection.PlantID
	}
	return []domain.PlantSpecimen{{ID: groupID + "-cluster", X: selection.X, Z: selection.Z}}
}

// surfaceFor looks up a surface and its material; surfaces with an unknown
// material never block planting.
func surfaceFor(template domain.GardenTemplate, surfaceID string) (domain.SpatialArea, domain.SurfaceKind, bool) {
	for _, area := range template.Surfaces {
		if area.ID == surfaceID {
			kind, ok := domain.SurfaceKindByID(area.Surface)
			return area, kind, ok
		}
	}
	return domain.SpatialArea{}, domain.SurfaceKind{}, false
}

// surfaceMessage keeps the path_clearance code and wording for paths so the
// existing UI copy stays valid; other blocking materials (paving, deck) report
// surface_conflict.
func surfaceMessage(area domain.SpatialArea, kind domain.SurfaceKind, plantName string) (string, string) {
	if kind.ID == "path" {
		return "path_clearance", fmt.Sprintf("%s 阻挡了「%s」的通行净空。", plantName, area.Name)
	}
	return "surface_conflict", fmt.Sprintf("%s 落在%s「%s」上，这里不能种植。", plantName, kind.Label, area.Name)
}

func exclusionMessage(template domain.GardenTemplate, featureID, plantName string) (string, string) {
	name := featureID
	for _, area := range template.ExclusionAreas {
		if area.ID == featureID {
			name = area.Name
			break
		}
	}
	switch featureID {
	case "stair-path":
		// Custom templates saved before surfaces existed still carry the
		// builtin stairs as an exclusion rectangle; keep their wording.
		return "path_clearance", fmt.Sprintf("%s 阻挡了「%s」的通行净空。", plantName, name)
	case "plum-root-zone":
		return "root_zone_conflict", fmt.Sprintf("%s 位于「%s」内，禁止在此深挖种植。", plantName, name)
	case "retaining-wall-setback":
		return "wall_setback", fmt.Sprintf("%s 过于靠近「%s」。", plantName, name)
	default:
		return "spatial_conflict", fmt.Sprintf("%s 与受保护区域「%s」冲突。", plantName, name)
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

// Habit scales, ordered. A plant fits a zone when its value is within one
// step of the zone's value, so evaluation stays data-driven for custom
// plants and custom templates alike.
var lightScale = []string{"full-sun", "partial-sun", "partial-shade", "shade"}
var waterScale = []string{"low", "dry-medium", "medium", "moist"}
var phScale = []string{"acidic", "slightly-acidic", "neutral", "alkaline"}

func scaleCompatible(scale []string, plant, zone string) bool {
	plantIndex, zoneIndex := indexOf(scale, plant), indexOf(scale, zone)
	if plantIndex < 0 || zoneIndex < 0 {
		return true // unknown values never generate warnings
	}
	diff := plantIndex - zoneIndex
	return diff >= -1 && diff <= 1
}

func lightCompatible(plant, zone string) bool { return scaleCompatible(lightScale, plant, zone) }
func waterCompatible(plant, zone string) bool { return scaleCompatible(waterScale, plant, zone) }
func phCompatible(plant, zone string) bool    { return scaleCompatible(phScale, plant, zone) }

func indexOf(values []string, target string) int {
	for index, value := range values {
		if value == target {
			return index
		}
	}
	return -1
}

var lightLabels = map[string]string{"full-sun": "全日照", "partial-sun": "半日照", "partial-shade": "半阴", "shade": "全阴"}
var waterLabels = map[string]string{"low": "耐旱少水", "dry-medium": "偏干", "medium": "中等", "moist": "湿润"}
var phLabels = map[string]string{"acidic": "酸性", "slightly-acidic": "微酸性", "neutral": "中性", "alkaline": "碱性"}

func lightLabel(value string) string { return labelOr(lightLabels, value) }
func waterLabel(value string) string { return labelOr(waterLabels, value) }
func phLabel(value string) string    { return labelOr(phLabels, value) }

func labelOr(labels map[string]string, value string) string {
	if label, ok := labels[value]; ok {
		return label
	}
	return value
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
