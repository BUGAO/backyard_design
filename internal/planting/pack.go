package planting

import (
	"math"

	"backyard-design/internal/domain"
	"backyard-design/internal/spatial"
)

func BuildPack(state domain.DesignState, plants []domain.PlantProfile, template domain.GardenTemplate, evaluation domain.RuleEvaluation) domain.PlantingPack {
	profiles := domain.MergedProfiles(state, plants)
	pack := domain.PlantingPack{Advisory: len(evaluation.HardWarnings) > 0}
	for _, warning := range evaluation.HardWarnings {
		pack.Warnings = append(pack.Warnings, warning.Message)
	}
	for _, selection := range state.Plants {
		if !selection.Enabled || selection.Count <= 0 {
			continue
		}
		profile, ok := profiles[selection.PlantID]
		if !ok {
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
		item := domain.PlantingPackItem{
			PlantID: selection.PlantID, Name: profile.CommonName, Count: selection.Count, ZoneID: zoneID,
			RecommendedSpacingM: profile.SpacingM, ActualSpacingM: averageNearestSpacing(selection.Specimens),
			CostLow: float64(selection.Count) * profile.CostLow, CostHigh: float64(selection.Count) * profile.CostHigh,
			InstallationNote: note,
		}
		pack.Items = append(pack.Items, item)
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
