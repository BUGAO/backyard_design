package planting

import (
	"testing"

	"backyard-design/internal/catalog"
	"backyard-design/internal/domain"
	"backyard-design/internal/rules"
)

func TestBuildPackIncludesCostsAndAdvisoryForHardWarnings(t *testing.T) {
	state := catalog.DefaultDesignState()
	state.Plants[1].Specimens = []domain.PlantSpecimen{{ID: "rose-1", X: 0, Z: 0.8}}
	evaluation := rules.Evaluate(state, catalog.DefaultPlants(), catalog.DefaultGardenTemplate())

	pack := BuildPack(state, catalog.DefaultPlants(), catalog.DefaultGardenTemplate(), evaluation)

	if !pack.Advisory || pack.TotalCostLow <= 0 || len(pack.Items) == 0 {
		t.Fatalf("expected advisory pack with costs, got %#v", pack)
	}
	if pack.Items[0].RecommendedSpacingM <= 0 {
		t.Fatalf("expected plant spacing, got %#v", pack.Items[0])
	}
}
