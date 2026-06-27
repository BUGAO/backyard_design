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
