package rules_test

import (
	"testing"

	"backyard-design/internal/catalog"
	"backyard-design/internal/domain"
	"backyard-design/internal/rules"
)

func TestEvaluateWarnsWhenSunPlantIsPlacedInShade(t *testing.T) {
	plants := catalog.DefaultPlants()
	template := catalog.DefaultGardenTemplate()
	state := domain.DefaultDesignState()
	state.Plants = []domain.PlantSelection{
		{PlantID: "rose", ZoneID: "plum-shade", Count: 5, Color: "#d96f85", Enabled: true},
	}

	result := rules.Evaluate(state, plants, template)

	if len(result.HardWarnings) == 0 {
		t.Fatalf("expected at least one hard warning, got none: %#v", result)
	}
	if result.HardWarnings[0].Code != "light_mismatch" {
		t.Fatalf("expected light_mismatch warning, got %#v", result.HardWarnings[0])
	}
	if result.OverallScore >= 90 {
		t.Fatalf("expected score to be reduced for a hard warning, got %d", result.OverallScore)
	}
}

func TestEvaluateRewardsBalancedFourSeasonStructure(t *testing.T) {
	plants := catalog.DefaultPlants()
	template := catalog.DefaultGardenTemplate()
	state := domain.DefaultDesignState()

	result := rules.Evaluate(state, plants, template)

	if result.OverallScore < 80 {
		t.Fatalf("expected default design to score well, got %d with %#v", result.OverallScore, result)
	}
	if result.CategoryScores["seasonalInterest"] < 75 {
		t.Fatalf("expected seasonal interest score, got %#v", result.CategoryScores)
	}
	if result.Summary == "" {
		t.Fatal("expected explanatory summary")
	}
}

func TestDefaultDesignHasExplicitSpecimensAndNoHardWarnings(t *testing.T) {
	state := domain.DefaultDesignState()
	for _, selection := range state.Plants {
		if len(selection.Specimens) != selection.Count {
			t.Fatalf("expected %s to define %d specimen positions, got %d", selection.PlantID, selection.Count, len(selection.Specimens))
		}
	}
	result := rules.Evaluate(state, catalog.DefaultPlants(), catalog.DefaultGardenTemplate())
	if len(result.HardWarnings) != 0 {
		t.Fatalf("expected fixed default plan to be ready to plant, got %#v", result.HardWarnings)
	}
}

func TestEvaluateUsesSpatialCoordinatesForPathAndSoilFit(t *testing.T) {
	plants := catalog.DefaultPlants()
	template := catalog.DefaultGardenTemplate()
	state := domain.DefaultDesignState()
	state.Plants = []domain.PlantSelection{
		{PlantID: "rose", ZoneID: "sunny-side-beds", X: 0, Z: 0.8, Count: 1, Color: "#d96f85", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "rose-1", X: 0, Z: 0.8}}},
	}

	result := rules.Evaluate(state, plants, template)

	if !hasCode(result.HardWarnings, "path_clearance") {
		t.Fatalf("expected a path clearance warning, got %#v", result.HardWarnings)
	}
	if _, ok := result.CategoryScores["soilFit"]; !ok {
		t.Fatalf("expected separate soil fit score, got %#v", result.CategoryScores)
	}
}

func TestEvaluateReportsMatureSpreadOverlap(t *testing.T) {
	plants := catalog.DefaultPlants()
	template := catalog.DefaultGardenTemplate()
	state := domain.DefaultDesignState()
	state.Plants = []domain.PlantSelection{
		{PlantID: "rose", ZoneID: "sunny-side-beds", X: -3, Z: -0.5, Count: 2, Color: "#d96f85", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "rose-1", X: -3, Z: -0.5}, {ID: "rose-2", X: -3.1, Z: -0.5}}},
	}

	result := rules.Evaluate(state, plants, template)

	if !hasCode(result.HardWarnings, "mature_spread_overlap") {
		t.Fatalf("expected overlap warning, got %#v", result.HardWarnings)
	}
}

func TestEvaluateIncludesCustomPlantsWithSelections(t *testing.T) {
	plants := catalog.DefaultPlants()
	template := catalog.DefaultGardenTemplate()
	state := domain.DefaultDesignState()
	state.CustomPlants = []domain.CustomPlant{
		{ID: "custom-sun-lover", Name: "自定义向日植物", Type: "perennial", Light: "full-sun", Water: "medium", PH: "neutral", MatureSpreadM: 0.5, SpacingM: 0.5},
	}
	// Place the full-sun custom plant into the partial-shade plum bed.
	state.Plants = []domain.PlantSelection{
		{PlantID: "custom-sun-lover", ZoneID: "plum-shade", X: 0.9, Z: -2.4, Count: 1, Color: "#ffcc00", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "custom-sun-lover-1", X: 0.9, Z: -2.4}}},
	}

	result := rules.Evaluate(state, plants, template)

	if !hasCode(result.HardWarnings, "light_mismatch") {
		t.Fatalf("expected custom plant to trigger light mismatch, got %#v", result.HardWarnings)
	}
}

func TestEvaluateWorksWithCustomTemplate(t *testing.T) {
	template := domain.GardenTemplate{
		ID: "custom-1", Name: "自定义花园", WidthM: 8, DepthM: 6,
		Zones: []domain.GardenZone{{ID: "bed-1", Name: "向阳床", Light: "full-sun", Water: "medium", PH: "neutral"}},
		PlantableAreas: []domain.SpatialArea{
			{ID: "bed-1", ZoneID: "bed-1", Name: "向阳床", Shape: "rectangle", X: 0, Z: 0, Width: 4, Depth: 2},
		},
	}
	state := domain.DesignState{
		TemplateID: "custom-1",
		Plants: []domain.PlantSelection{
			{PlantID: "rose", ZoneID: "bed-1", X: 0.5, Z: 0.3, Count: 1, Color: "#d96f85", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "rose-1", X: 0.5, Z: 0.3}}},
			{PlantID: "hosta", ZoneID: "bed-1", X: 5, Z: 2.8, Count: 1, Color: "#4f7344", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "hosta-1", X: 5, Z: 2.8}}},
		},
	}

	result := rules.Evaluate(state, catalog.DefaultPlants(), template)

	if !hasCode(result.HardWarnings, "outside_plantable_area") {
		t.Fatalf("expected hosta outside the bed to warn, got %#v", result.HardWarnings)
	}
	for _, warning := range result.HardWarnings {
		for _, plantID := range warning.RelatedPlantIDs {
			if plantID == "rose" && warning.Code == "outside_plantable_area" {
				t.Fatalf("rose inside the bed should not warn: %#v", warning)
			}
		}
	}
}

func hasCode(messages []domain.RuleMessage, code string) bool {
	for _, message := range messages {
		if message.Code == code {
			return true
		}
	}
	return false
}
