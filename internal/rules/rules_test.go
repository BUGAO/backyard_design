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

func hasCode(messages []domain.RuleMessage, code string) bool {
	for _, message := range messages {
		if message.Code == code {
			return true
		}
	}
	return false
}
