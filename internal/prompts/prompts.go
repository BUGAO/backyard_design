package prompts

import (
	"fmt"
	"strings"

	"backyard-design/internal/domain"
)

func BuildImagePrompt(state domain.DesignState, plants []domain.PlantProfile, template domain.GardenTemplate, evaluation domain.RuleEvaluation) string {
	plantByID := make(map[string]domain.PlantProfile)
	for _, plant := range plants {
		plantByID[plant.ID] = plant
	}
	zoneByID := make(map[string]domain.GardenZone)
	for _, zone := range template.Zones {
		zoneByID[zone.ID] = zone
	}

	var plantLines []string
	for _, selection := range state.Plants {
		if !selection.Enabled || selection.Count <= 0 {
			continue
		}
		plant := plantByID[selection.PlantID]
		zone := zoneByID[selection.ZoneID]
		plantLines = append(plantLines, fmt.Sprintf("- %s: %d plants in %s, color reference %s, requirements %s light / %s water / %s pH.", plant.CommonName, selection.Count, zone.Name, selection.Color, plant.Light, plant.Water, plant.PH))
	}
	for _, custom := range state.CustomPlants {
		if custom.Count <= 0 {
			continue
		}
		zone := zoneByID[custom.ZoneID]
		plantLines = append(plantLines, fmt.Sprintf("- %s (%s): %d in %s, color reference %s, requirements %s light / %s water / %s pH.", custom.Name, custom.Type, custom.Count, zone.Name, custom.Color, custom.Light, custom.Water, custom.PH))
	}

	var ruleLines []string
	for _, warning := range evaluation.HardWarnings {
		ruleLines = append(ruleLines, "- Avoid: "+warning.Message)
	}
	for _, suggestion := range evaluation.SoftSuggestions {
		ruleLines = append(ruleLines, "- Consider: "+suggestion.Message)
	}
	if len(ruleLines) == 0 {
		ruleLines = append(ruleLines, "- Keep the current rule-compliant plant placements believable and maintainable.")
	}

	return strings.Join([]string{
		"Use case: photorealistic-natural",
		"Asset type: front-facing backyard landscape concept rendering",
		"Primary request: Generate a realistic front-facing backyard landscape concept rendering based on the fixed south-facing backyard template.",
		"Existing structure to preserve: gray block retaining wall, central stairs, cedar fence, mature plum tree, upper terrace planting bed, background evergreens, and lower lawn geometry.",
		"Camera/composition: " + state.Style.ImageView + ".",
		"Hardscape: " + state.Style.HardscapeNote + ".",
		"Planting plan:",
		strings.Join(plantLines, "\n"),
		"Rule-aware constraints:",
		strings.Join(ruleLines, "\n"),
		"Mood and palette: " + state.Style.Mood + "; " + state.Style.Palette + ".",
		"Negative constraints: no people, no pool, no deck, no pergola, no large furniture, no text labels, no watermark; keep plant spacing believable and maintainable.",
	}, "\n")
}
