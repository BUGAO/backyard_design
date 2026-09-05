package rules_test

import (
	"strings"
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

func TestEvaluateReportsPolygonExclusionConflict(t *testing.T) {
	template := surfaceTestTemplate()
	template.ExclusionAreas = []domain.SpatialArea{
		{ID: "old-well", Name: "老井", Shape: "polygon", X: 1, Z: 0.5, Points: [][2]float64{{-0.5, -0.5}, {0.5, -0.5}, {0.5, 0.5}, {-0.5, 0.5}}},
	}

	result := rules.Evaluate(singleRose(1.2, 0.6), catalog.DefaultPlants(), template)

	warning, ok := findCode(result.HardWarnings, "spatial_conflict")
	if !ok {
		t.Fatalf("expected a polygon exclusion conflict, got %#v", result.HardWarnings)
	}
	if len(warning.RelatedFeatureIDs) != 1 || warning.RelatedFeatureIDs[0] != "old-well" || !strings.Contains(warning.Message, "老井") {
		t.Fatalf("expected the conflict to name the polygon exclusion, got %#v", warning)
	}
	clear := rules.Evaluate(singleRose(-1.5, 0), catalog.DefaultPlants(), template)
	if hasCode(clear.HardWarnings, "spatial_conflict") {
		t.Fatalf("expected a rose outside the polygon to pass, got %#v", clear.HardWarnings)
	}
}

func TestEvaluateReportsPathClearanceOnPathSurface(t *testing.T) {
	template := surfaceTestTemplate()
	template.Surfaces = []domain.SpatialArea{
		{ID: "walk", Name: "石板小径", Shape: "polygon", Surface: "path", X: 0, Z: 0, Points: [][2]float64{{-2, -0.4}, {2, -0.4}, {2, 0.4}, {-2, 0.4}}},
	}

	result := rules.Evaluate(singleRose(0.5, 0.1), catalog.DefaultPlants(), template)

	warning, ok := findCode(result.HardWarnings, "path_clearance")
	if !ok {
		t.Fatalf("expected a path clearance warning on the path surface, got %#v", result.HardWarnings)
	}
	if len(warning.RelatedFeatureIDs) != 1 || warning.RelatedFeatureIDs[0] != "walk" || len(warning.RelatedSpecimenIDs) != 1 || warning.RelatedSpecimenIDs[0] != "rose-1" {
		t.Fatalf("expected the warning to link the surface and specimen, got %#v", warning)
	}
	if warning.Message != "灌木月季 阻挡了「石板小径」的通行净空。" {
		t.Fatalf("expected the path clearance wording, got %q", warning.Message)
	}
	if hasCode(result.HardWarnings, "surface_conflict") {
		t.Fatalf("paths must only report path_clearance, got %#v", result.HardWarnings)
	}
	off := rules.Evaluate(singleRose(0.5, 1.2), catalog.DefaultPlants(), template)
	if len(off.HardWarnings) != 0 {
		t.Fatalf("expected a rose beside the path to pass, got %#v", off.HardWarnings)
	}
}

func TestEvaluateReportsSurfaceConflictForPavingAndDeck(t *testing.T) {
	for _, c := range []struct{ kind, label string }{{"paving", "铺装"}, {"deck", "木平台"}} {
		template := surfaceTestTemplate()
		template.Surfaces = []domain.SpatialArea{{ID: "patio", Name: "露台", Shape: "rectangle", Surface: c.kind, X: 0, Z: 0, Width: 2, Depth: 2}}

		result := rules.Evaluate(singleRose(0.3, 0.3), catalog.DefaultPlants(), template)

		warning, ok := findCode(result.HardWarnings, "surface_conflict")
		if !ok {
			t.Fatalf("%s: expected a surface conflict, got %#v", c.kind, result.HardWarnings)
		}
		if !strings.Contains(warning.Message, c.label) || !strings.Contains(warning.Message, "露台") {
			t.Fatalf("%s: expected the message to name the material and surface, got %q", c.kind, warning.Message)
		}
		if len(warning.RelatedFeatureIDs) != 1 || warning.RelatedFeatureIDs[0] != "patio" {
			t.Fatalf("%s: expected the surface id on the warning, got %#v", c.kind, warning)
		}
		if hasCode(result.HardWarnings, "path_clearance") {
			t.Fatalf("%s: only paths report path_clearance, got %#v", c.kind, result.HardWarnings)
		}
	}
}

func TestEvaluateDoesNotFlagLawnOrGravelSurfaces(t *testing.T) {
	for _, kind := range []string{"lawn", "gravel"} {
		template := surfaceTestTemplate()
		template.Surfaces = []domain.SpatialArea{{ID: "ground", Name: "地面", Shape: "circle", Surface: kind, X: 0, Z: 0, Radius: 1.5}}

		inside := rules.Evaluate(singleRose(0.2, -0.2), catalog.DefaultPlants(), template)
		if len(inside.HardWarnings) != 0 {
			t.Fatalf("%s: expected walkable ground inside the bed to pass, got %#v", kind, inside.HardWarnings)
		}

		// Off the bed the specimen is still outside the plantable area, but
		// never a surface conflict.
		template.Surfaces[0].X, template.Surfaces[0].Z = 3.5, 2.5
		outside := rules.Evaluate(singleRose(3.5, 2.5), catalog.DefaultPlants(), template)
		if !hasCode(outside.HardWarnings, "outside_plantable_area") {
			t.Fatalf("%s: expected outside_plantable_area off the bed, got %#v", kind, outside.HardWarnings)
		}
		if hasCode(outside.HardWarnings, "surface_conflict") || hasCode(outside.HardWarnings, "path_clearance") {
			t.Fatalf("%s: walkable ground must not raise surface warnings, got %#v", kind, outside.HardWarnings)
		}
	}
}

func TestEvaluateKeepsLegacyStairPathExclusionWording(t *testing.T) {
	// Custom templates saved before surfaces existed still carry the builtin
	// stairs as an exclusion rectangle with the same id.
	template := surfaceTestTemplate()
	template.ExclusionAreas = []domain.SpatialArea{{ID: "stair-path", Name: "中央台阶与平台", Shape: "rectangle", X: 0, Z: 0, Width: 1.9, Depth: 2.3}}

	result := rules.Evaluate(singleRose(0, 0.5), catalog.DefaultPlants(), template)

	warning, ok := findCode(result.HardWarnings, "path_clearance")
	if !ok {
		t.Fatalf("expected the legacy stair-path exclusion to keep path_clearance, got %#v", result.HardWarnings)
	}
	if warning.Message != "灌木月季 阻挡了「中央台阶与平台」的通行净空。" {
		t.Fatalf("expected the legacy wording, got %q", warning.Message)
	}
}

func TestEvaluateReportsSharedStairPathIDOnce(t *testing.T) {
	// A pre-surfaces custom template restored with 恢复默认地形 used to carry the
	// stairs in both lists under the same id: the exclusion branch already
	// reports it, the surface branch must not add a duplicate.
	plants := catalog.DefaultPlants()
	template := catalog.DefaultGardenTemplate()
	template.ExclusionAreas = append(template.ExclusionAreas, domain.SpatialArea{ID: "stair-path", Name: "中央台阶与平台", Shape: "rectangle", X: 0, Z: 0.5, Width: 1.9, Depth: 2.3})
	state := domain.DefaultDesignState()
	state.Plants = []domain.PlantSelection{
		{PlantID: "rose", ZoneID: "sunny-side-beds", X: 0, Z: 0.8, Count: 1, Color: "#d96f85", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "rose-1", X: 0, Z: 0.8}}},
	}

	result := rules.Evaluate(state, plants, template)

	clearance := 0
	for _, warning := range result.HardWarnings {
		if warning.Code == "path_clearance" {
			clearance++
		}
	}
	if clearance != 1 {
		t.Fatalf("expected exactly one path_clearance warning for the shared stair-path id, got %d: %#v", clearance, result.HardWarnings)
	}
}

func TestEvaluateBuiltinStairPathSurfaceLinksFeatureID(t *testing.T) {
	plants := catalog.DefaultPlants()
	template := catalog.DefaultGardenTemplate()
	state := domain.DefaultDesignState()
	state.Plants = []domain.PlantSelection{
		{PlantID: "rose", ZoneID: "sunny-side-beds", X: 0, Z: 0.8, Count: 1, Color: "#d96f85", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "rose-1", X: 0, Z: 0.8}}},
	}

	result := rules.Evaluate(state, plants, template)

	warning, ok := findCode(result.HardWarnings, "path_clearance")
	if !ok {
		t.Fatalf("expected the builtin path surface to warn, got %#v", result.HardWarnings)
	}
	if len(warning.RelatedFeatureIDs) != 1 || warning.RelatedFeatureIDs[0] != "stair-path" || warning.Message != "灌木月季 阻挡了「中央台阶与平台」的通行净空。" {
		t.Fatalf("expected the builtin wording and surface id, got %#v", warning)
	}

	// The chamfered south corners are no longer part of the path.
	state.Plants[0].Specimens[0] = domain.PlantSpecimen{ID: "rose-1", X: 0.9, Z: 1.65}
	corner := rules.Evaluate(state, plants, template)
	if hasCode(corner.HardWarnings, "path_clearance") {
		t.Fatalf("expected the chamfered corner to be outside the path, got %#v", corner.HardWarnings)
	}
}

// surfaceTestTemplate is an 8×6 custom garden with one full-sun bed
// (x ∈ [-3, 3], z ∈ [-2, 2]) that matches the rose's habits.
func surfaceTestTemplate() domain.GardenTemplate {
	return domain.GardenTemplate{
		ID: "custom-surfaces", Name: "自定义花园", WidthM: 8, DepthM: 6,
		Zones:          []domain.GardenZone{{ID: "bed-1", Name: "向阳床", Light: "full-sun", Water: "medium", PH: "neutral"}},
		PlantableAreas: []domain.SpatialArea{{ID: "bed-1", ZoneID: "bed-1", Name: "向阳床", Shape: "rectangle", X: 0, Z: 0, Width: 6, Depth: 4}},
	}
}

func singleRose(x, z float64) domain.DesignState {
	return domain.DesignState{
		TemplateID: "custom-surfaces",
		Plants: []domain.PlantSelection{
			{PlantID: "rose", ZoneID: "bed-1", X: x, Z: z, Count: 1, Color: "#d96f85", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "rose-1", X: x, Z: z}}},
		},
	}
}

func findCode(messages []domain.RuleMessage, code string) (domain.RuleMessage, bool) {
	for _, message := range messages {
		if message.Code == code {
			return message, true
		}
	}
	return domain.RuleMessage{}, false
}

func hasCode(messages []domain.RuleMessage, code string) bool {
	_, ok := findCode(messages, code)
	return ok
}

func TestEvaluateCoversEverySpecimenAcrossGroupsOfOneSpecies(t *testing.T) {
	plants := catalog.DefaultPlants()
	template := catalog.DefaultGardenTemplate()
	state := domain.DefaultDesignState()
	// Two groups of the same species: the first carries explicit specimens, the
	// second is a legacy centre-only group whose fallback specimen id is keyed
	// by the group id, so the two groups never share a specimen id.
	state.Plants = []domain.PlantSelection{
		{ID: "rose", PlantID: "rose", ZoneID: "sunny-side-beds", X: 0, Z: 0.8, Count: 1, Color: "#d96f85", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "rose-1", X: 0, Z: 0.8}}},
		{ID: "rose-k2", PlantID: "rose", ZoneID: "sunny-side-beds", X: 0.3, Z: 0.8, Count: 1, Color: "#d96f85", Enabled: true},
	}

	result := rules.Evaluate(state, plants, template)

	specimenIDs := map[string]bool{}
	for _, warning := range result.HardWarnings {
		if warning.Code != "path_clearance" {
			continue
		}
		for _, id := range warning.RelatedSpecimenIDs {
			specimenIDs[id] = true
		}
	}
	if !specimenIDs["rose-1"] || !specimenIDs["rose-k2-cluster"] {
		t.Fatalf("expected path clearance warnings for the specimens of both rose groups, got %#v", result.HardWarnings)
	}
}
