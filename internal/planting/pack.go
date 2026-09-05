package planting

import (
	"math"

	"backyard-design/internal/domain"
	"backyard-design/internal/spatial"
)

// BuildPack lists one row per species: several planting groups of the same
// species (PlantSelection.ID differs, PlantID equal) are merged — counts add
// up, specimens are pooled before the actual-spacing average, costs follow
// the total count, and the zone is taken from the first group. Rows keep the
// order in which a species first appears in the design.
func BuildPack(state domain.DesignState, plants []domain.PlantProfile, template domain.GardenTemplate, evaluation domain.RuleEvaluation) domain.PlantingPack {
	profiles := domain.MergedProfiles(state, plants)
	pack := domain.PlantingPack{Advisory: len(evaluation.HardWarnings) > 0}
	for _, warning := range evaluation.HardWarnings {
		pack.Warnings = append(pack.Warnings, warning.Message)
	}
	rowByPlant := map[string]int{}
	specimensByPlant := map[string][]domain.PlantSpecimen{}
	for _, selection := range state.Plants {
		if !selection.Enabled || selection.Count <= 0 {
			continue
		}
		profile, ok := profiles[selection.PlantID]
		if !ok {
			continue
		}
		specimensByPlant[selection.PlantID] = append(specimensByPlant[selection.PlantID], selection.Specimens...)
		if index, merged := rowByPlant[selection.PlantID]; merged {
			pack.Items[index].Count += selection.Count
			continue
		}
		zoneID := selection.ZoneID
		if location := spatial.ResolvePosition(template, selection.X, selection.Z); location.ZoneID != "" {
			zoneID = location.ZoneID
		}
		note := profile.Notes
		if profile.Custom {
			note = "自定义植物：请自行核对苗源、价格与种植要求。"
		}
		rowByPlant[selection.PlantID] = len(pack.Items)
		pack.Items = append(pack.Items, domain.PlantingPackItem{
			PlantID: selection.PlantID, Name: profile.CommonName, Count: selection.Count, ZoneID: zoneID,
			RecommendedSpacingM: profile.SpacingM, InstallationNote: note,
		})
	}
	for index := range pack.Items {
		item := &pack.Items[index]
		profile := profiles[item.PlantID]
		item.ActualSpacingM = averageNearestSpacing(specimensByPlant[item.PlantID])
		item.CostLow = float64(item.Count) * profile.CostLow
		item.CostHigh = float64(item.Count) * profile.CostHigh
		pack.TotalCostLow += item.CostLow
		pack.TotalCostHigh += item.CostHigh
	}
	return pack
}

func averageNearestSpacing(specimens []domain.PlantSpecimen) float64 {
	if len(specimens) < 2 {
		return 0
	}
	total := 0.0
	for index, specimen := range specimens {
		nearest := math.Inf(1)
		for otherIndex, other := range specimens {
			if index == otherIndex {
				continue
			}
			nearest = math.Min(nearest, math.Hypot(specimen.X-other.X, specimen.Z-other.Z))
		}
		total += nearest
	}
	return math.Round(total/float64(len(specimens))*100) / 100
}
