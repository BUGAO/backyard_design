package prompts

import (
	"fmt"
	"math"
	"strings"

	"backyard-design/internal/domain"
	"backyard-design/internal/spatial"
)

func BuildImagePrompt(state domain.DesignState, plants []domain.PlantProfile, template domain.GardenTemplate, evaluation domain.RuleEvaluation) string {
	return NewDeterministicComposer().Compose(BuildDesignBrief(state, plants, template, evaluation))
}

type DesignBrief struct {
	Site        BriefSite          `json:"site"`
	Terrain     string             `json:"terrain"`
	Placements  []BriefPlacement   `json:"placements"`
	Rules       BriefRules         `json:"rules"`
	Style       domain.DesignStyle `json:"style"`
	Constraints []BriefConstraint  `json:"constraints"`
	Surfaces    []BriefSurface     `json:"surfaces,omitempty"`
}

// BriefConstraint is a region the rendering must keep free of plants: an
// exclusion area (Kind = its shape) or a blocking surface (Kind = the
// material's prompt noun).
type BriefConstraint struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Kind string `json:"kind"`
}

// BriefSurface summarises one template surface: Kind is the SurfaceKind id,
// WidthM/DepthM the axis-aligned footprint and AreaM2 the true area.
type BriefSurface struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Kind   string  `json:"kind"`
	WidthM float64 `json:"widthM"`
	DepthM float64 `json:"depthM"`
	AreaM2 float64 `json:"areaM2"`
}

type BriefSite struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

type BriefPlacement struct {
	PlantID             string                  `json:"plantId"`
	Name                string                  `json:"name"`
	ZoneID              string                  `json:"zoneId"`
	ZoneName            string                  `json:"zoneName"`
	X                   float64                 `json:"x"`
	Z                   float64                 `json:"z"`
	Count               int                     `json:"count"`
	Color               string                  `json:"color"`
	Requirements        string                  `json:"requirements"`
	PositionDescription string                  `json:"positionDescription"`
	Specimens           []BriefSpecimenPosition `json:"specimens,omitempty"`
}

type BriefSpecimenPosition struct {
	ID string  `json:"id"`
	X  float64 `json:"x"`
	Z  float64 `json:"z"`
}

type BriefRules struct {
	Summary     string   `json:"summary"`
	Warnings    []string `json:"warnings"`
	Suggestions []string `json:"suggestions"`
}

type Composer interface {
	Compose(DesignBrief) string
}

type DeterministicComposer struct{}

func NewDeterministicComposer() DeterministicComposer {
	return DeterministicComposer{}
}

// describeTerrain composes a deterministic English terrain sentence from the
// template's terraces and structures, so custom hardscape edits flow into the
// image prompt without template-id special cases.
func describeTerrain(template domain.GardenTemplate) string {
	base := fmt.Sprintf("Rectangular garden, %.1f m wide by %.1f m deep, with raised soil planting beds laid out exactly as specified in the planting plan.", template.WidthM, template.DepthM)
	var features []string
	for _, terrace := range template.Terraces {
		features = append(features, fmt.Sprintf("a raised earth terrace %.1f m wide and %.1f m deep elevated %.2f m", terrace.Width, terrace.Depth, terrace.Elevation))
	}
	for _, structure := range template.Structures {
		switch structure.Kind {
		case "retaining-wall":
			features = append(features, fmt.Sprintf("a %.2f m tall block retaining wall spanning %.1f m", structure.Height, structure.Width))
		case "stairs":
			steps := structure.Steps
			if steps <= 0 {
				steps = 5
			}
			features = append(features, fmt.Sprintf("garden stairs with %d treads climbing %.2f m", steps, structure.Height))
		case "fence":
			features = append(features, fmt.Sprintf("a %.2f m tall wooden fence running %.1f m", structure.Height, structure.Width))
		case "platform":
			features = append(features, fmt.Sprintf("a stone platform %.1f m by %.1f m", structure.Width, structure.Depth))
		case "tree":
			features = append(features, fmt.Sprintf("a mature existing tree about %.1f m tall with a %.1f m canopy", structure.Height, structure.Width))
		}
	}
	for _, surface := range template.Surfaces {
		kind, ok := domain.SurfaceKindByID(surface.Surface)
		if !ok {
			continue
		}
		width, depth := spatial.Footprint(surface)
		features = append(features, fmt.Sprintf("a %s about %.1f m by %.1f m", kind.PromptNoun, width, depth))
	}
	if len(features) > 0 {
		base += " Hardscape and terrain: " + strings.Join(features, "; ") + "."
	}
	if template.Description != "" {
		base += " " + template.Description
	}
	return base
}

func BuildDesignBrief(state domain.DesignState, plants []domain.PlantProfile, template domain.GardenTemplate, evaluation domain.RuleEvaluation) DesignBrief {
	plantByID := domain.MergedProfiles(state, plants)
	zoneByID := make(map[string]domain.GardenZone)
	for _, zone := range template.Zones {
		zoneByID[zone.ID] = zone
	}

	terrain := describeTerrain(template)

	brief := DesignBrief{
		Site: BriefSite{
			Name:        template.Name,
			Description: template.Description,
		},
		Terrain: terrain,
		Style:   state.Style,
		Rules:   BriefRules{Summary: evaluation.Summary},
	}
	for _, area := range template.ExclusionAreas {
		brief.Constraints = append(brief.Constraints, BriefConstraint{ID: area.ID, Name: area.Name, Kind: area.Shape})
	}
	for _, surface := range template.Surfaces {
		kind, ok := domain.SurfaceKindByID(surface.Surface)
		if !ok {
			continue
		}
		width, depth := spatial.Footprint(surface)
		brief.Surfaces = append(brief.Surfaces, BriefSurface{ID: surface.ID, Name: surface.Name, Kind: kind.ID, WidthM: round(width), DepthM: round(depth), AreaM2: round(spatial.AreaM2(surface))})
		if kind.BlocksPlanting {
			brief.Constraints = append(brief.Constraints, BriefConstraint{ID: surface.ID, Name: surface.Name, Kind: kind.PromptNoun})
		}
	}

	for _, selection := range state.Plants {
		if !selection.Enabled || selection.Count <= 0 {
			continue
		}
		plant := plantByID[selection.PlantID]
		zone := zoneByID[selection.ZoneID]
		placement := BriefPlacement{
			PlantID:             selection.PlantID,
			Name:                plant.CommonName,
			ZoneID:              selection.ZoneID,
			ZoneName:            zone.Name,
			X:                   round(selection.X),
			Z:                   round(selection.Z),
			Count:               selection.Count,
			Color:               selection.Color,
			Requirements:        fmt.Sprintf("%s light / %s water / %s pH", plant.Light, plant.Water, plant.PH),
			PositionDescription: describePosition(selection.X, selection.Z, zone.Name),
		}
		for _, specimen := range selection.Specimens {
			placement.Specimens = append(placement.Specimens, BriefSpecimenPosition{
				ID: specimen.ID,
				X:  round(specimen.X),
				Z:  round(specimen.Z),
			})
		}
		brief.Placements = append(brief.Placements, placement)
	}
	// Custom plants placed through selections are already covered above;
	// legacy custom plants without a selection keep their decorative spot.
	selectedIDs := make(map[string]bool)
	for _, selection := range state.Plants {
		selectedIDs[selection.PlantID] = true
	}
	for _, custom := range state.CustomPlants {
		if custom.Count <= 0 || selectedIDs[custom.ID] {
			continue
		}
		zone := zoneByID[custom.ZoneID]
		brief.Placements = append(brief.Placements, BriefPlacement{
			PlantID:             custom.ID,
			Name:                custom.Name,
			ZoneID:              custom.ZoneID,
			ZoneName:            zone.Name,
			X:                   round(0.95),
			Z:                   round(-2.55),
			Count:               custom.Count,
			Color:               custom.Color,
			Requirements:        fmt.Sprintf("%s light / %s water / %s pH", custom.Light, custom.Water, custom.PH),
			PositionDescription: describePosition(0.95, -2.55, zone.Name),
		})
	}

	for _, warning := range evaluation.HardWarnings {
		brief.Rules.Warnings = append(brief.Rules.Warnings, warning.Message)
	}
	for _, suggestion := range evaluation.SoftSuggestions {
		brief.Rules.Suggestions = append(brief.Rules.Suggestions, suggestion.Message)
	}
	return brief
}

func (DeterministicComposer) Compose(brief DesignBrief) string {
	var plantLines []string
	for _, placement := range brief.Placements {
		line := fmt.Sprintf("- %s: %d plants in %s, positioned %s (cluster center scene coordinates x %.2f, z %.2f), color reference %s, requirements %s.", placement.Name, placement.Count, placement.ZoneName, placement.PositionDescription, placement.X, placement.Z, placement.Color, placement.Requirements)
		if len(placement.Specimens) > 0 {
			var specimenLines []string
			for _, specimen := range placement.Specimens {
				specimenLines = append(specimenLines, fmt.Sprintf("%s at x %.2f, z %.2f", specimen.ID, specimen.X, specimen.Z))
			}
			line += " Use these individual specimen positions: " + strings.Join(specimenLines, "; ") + "."
		}
		plantLines = append(plantLines, line)
	}
	var ruleLines []string
	for _, constraint := range brief.Constraints {
		ruleLines = append(ruleLines, fmt.Sprintf("- Preserve %s (%s); do not place plants inside it.", constraint.Name, constraint.Kind))
	}
	for _, warning := range brief.Rules.Warnings {
		ruleLines = append(ruleLines, "- Avoid: "+warning)
	}
	for _, suggestion := range brief.Rules.Suggestions {
		ruleLines = append(ruleLines, "- Consider: "+suggestion)
	}
	if len(ruleLines) == 0 {
		ruleLines = append(ruleLines, "- Keep the current rule-compliant plant placements believable and maintainable.")
	}
	// Negative constraints must not contradict the plan: a designed deck
	// surface lifts the "no deck" ban.
	negatives := []string{"no people", "no pool"}
	if !brief.hasSurface("deck") {
		negatives = append(negatives, "no deck")
	}
	negatives = append(negatives, "no pergola", "no large furniture", "no text labels", "no watermark")

	return strings.Join([]string{
		"Use case: photorealistic-natural",
		"Asset type: front-facing backyard landscape concept rendering",
		"Design brief summary: " + brief.Site.Name + " — " + brief.Site.Description,
		"Primary request: Generate a realistic front-facing backyard landscape concept rendering from this reviewed garden design brief, preserving the exact spatial intent rather than inventing a new layout.",
		"Terrain and existing structure: " + brief.Terrain,
		"Camera/composition: " + brief.Style.ImageView + ".",
		"Hardscape: " + brief.Style.HardscapeNote + ".",
		"Planting plan:",
		strings.Join(plantLines, "\n"),
		"Rule-aware constraints:",
		strings.Join(ruleLines, "\n"),
		"Mood and palette: " + brief.Style.Mood + "; " + brief.Style.Palette + ".",
		"Negative constraints: " + strings.Join(negatives, ", ") + "; keep plant spacing believable and maintainable.",
	}, "\n")
}

// hasSurface reports whether the brief carries a surface of the given kind.
func (brief DesignBrief) hasSurface(kind string) bool {
	for _, surface := range brief.Surfaces {
		if surface.Kind == kind {
			return true
		}
	}
	return false
}

func describePosition(x, z float64, zoneName string) string {
	eastWest := "center"
	if x < -1.2 {
		eastWest = "west"
	} else if x > 1.2 {
		eastWest = "east"
	}
	northSouth := "middle"
	if z < -2.2 {
		northSouth = "back/north"
	} else if z > 1.2 {
		northSouth = "front/south"
	}
	return fmt.Sprintf("in the %s %s portion of %s", eastWest, northSouth, zoneName)
}

func round(value float64) float64 {
	return math.Round(value*100) / 100
}
