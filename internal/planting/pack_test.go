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

func TestBuildPackMergesGroupsOfOneSpecies(t *testing.T) {
	plants := catalog.DefaultPlants()
	template := catalog.DefaultGardenTemplate()
	state := domain.DefaultDesignState()
	state.Plants = []domain.PlantSelection{
		{ID: "rose", PlantID: "rose", ZoneID: "sunny-side-beds", X: -4.28, Z: -0.7, Count: 2, Color: "#d96f85", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "rose-1", X: -5, Z: -1.3}, {ID: "rose-2", X: -4, Z: -1.3}}},
		{ID: "peony", PlantID: "peony", ZoneID: "sunny-side-beds", X: 3.2, Z: -0.55, Count: 1, Color: "#f0d7d2", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "peony-1", X: 3.2, Z: -0.55}}},
		{ID: "rose-k2", PlantID: "rose", ZoneID: "sunny-side-beds", X: 3.2, Z: -1.2, Count: 3, Color: "#d96f85", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "rose-k2-1", X: 2.2, Z: -1.2}, {ID: "rose-k2-2", X: 3.2, Z: -1.2}, {ID: "rose-k2-3", X: 4.2, Z: -1.2}}},
	}
	evaluation := rules.Evaluate(state, plants, template)

	pack := BuildPack(state, plants, template, evaluation)

	if len(pack.Items) != 2 {
		t.Fatalf("expected one row per species, got %#v", pack.Items)
	}
	rose := pack.Items[0]
	if rose.PlantID != "rose" || rose.Count != 5 {
		t.Fatalf("expected the rose row first with the summed count 5, got %#v", rose)
	}
	var profile domain.PlantProfile
	for _, candidate := range plants {
		if candidate.ID == "rose" {
			profile = candidate
		}
	}
	if rose.CostLow != 5*profile.CostLow || rose.CostHigh != 5*profile.CostHigh {
		t.Fatalf("expected costs for the merged count, got %#v", rose)
	}
	if rose.ActualSpacingM != 1 {
		t.Fatalf("expected the nearest-neighbour spacing over the pooled specimens (1.0), got %v", rose.ActualSpacingM)
	}
	if pack.TotalCostLow != rose.CostLow+pack.Items[1].CostLow {
		t.Fatalf("expected totals to follow the merged rows, got %#v", pack)
	}
}
