package prompts_test

import (
	"strings"
	"testing"

	"backyard-design/internal/catalog"
	"backyard-design/internal/domain"
	"backyard-design/internal/prompts"
	"backyard-design/internal/rules"
)

func TestBuildImagePromptIncludesStructuredDesignAndConstraints(t *testing.T) {
	plants := catalog.DefaultPlants()
	template := catalog.DefaultGardenTemplate()
	state := domain.DefaultDesignState()
	state.CustomPlants = append(state.CustomPlants, domain.CustomPlant{
		ID: "custom-maple", Name: "Japanese maple", Type: "small tree", ZoneID: "plum-shade",
		Count: 1, Color: "#b34f5c", Light: "partial shade", Water: "medium", PH: "slightly acidic",
	})
	evaluation := rules.Evaluate(state, plants, template)

	prompt := prompts.BuildImagePrompt(state, plants, template, evaluation)

	required := []string{
		"front-facing backyard landscape concept rendering",
		"retaining wall",
		"stairs with 6 treads",
		"mature existing tree",
		"绣球",
		"Japanese maple",
		"Rule-aware constraints",
		"no people",
	}
	for _, fragment := range required {
		if !strings.Contains(prompt, fragment) {
			t.Fatalf("expected prompt to contain %q\nprompt:\n%s", fragment, prompt)
		}
	}
}

func TestBuildDesignBriefIncludesPlacementCoordinatesForAgentComposition(t *testing.T) {
	plants := catalog.DefaultPlants()
	template := catalog.DefaultGardenTemplate()
	state := domain.DefaultDesignState()
	state.Plants[1].X = -3.25
	state.Plants[1].Z = -0.4
	evaluation := rules.Evaluate(state, plants, template)

	brief := prompts.BuildDesignBrief(state, plants, template, evaluation)

	if brief.Site.Name == "" {
		t.Fatal("expected site name in design brief")
	}
	if len(brief.Placements) == 0 {
		t.Fatal("expected plant placements in design brief")
	}
	var rose prompts.BriefPlacement
	for _, placement := range brief.Placements {
		if placement.PlantID == "rose" {
			rose = placement
		}
	}
	if rose.PlantID == "" {
		t.Fatalf("expected rose placement in brief: %#v", brief.Placements)
	}
	if rose.X != -3.25 || rose.Z != -0.4 {
		t.Fatalf("expected explicit rose coordinates in brief, got %#v", rose)
	}
	if !strings.Contains(rose.PositionDescription, "west") {
		t.Fatalf("expected human position description, got %q", rose.PositionDescription)
	}

	prompt := prompts.NewDeterministicComposer().Compose(brief)
	for _, fragment := range []string{"Design brief summary", "west", "灌木月季", "Rule-aware constraints"} {
		if !strings.Contains(prompt, fragment) {
			t.Fatalf("expected composed prompt to contain %q\nprompt:\n%s", fragment, prompt)
		}
	}
}

func TestBuildDesignBriefIncludesIndividualSpecimenCoordinates(t *testing.T) {
	plants := catalog.DefaultPlants()
	template := catalog.DefaultGardenTemplate()
	state := domain.DefaultDesignState()
	state.Plants[1].Specimens = []domain.PlantSpecimen{
		{ID: "rose-1", X: -4.1, Z: -0.7},
		{ID: "rose-2", X: -3.2, Z: -0.35},
	}
	evaluation := rules.Evaluate(state, plants, template)

	brief := prompts.BuildDesignBrief(state, plants, template, evaluation)

	var rose prompts.BriefPlacement
	for _, placement := range brief.Placements {
		if placement.PlantID == "rose" {
			rose = placement
		}
	}
	if len(rose.Specimens) != 2 {
		t.Fatalf("expected rose specimen coordinates in brief, got %#v", rose.Specimens)
	}
	if rose.Specimens[0].ID != "rose-1" || rose.Specimens[0].X != -4.1 || rose.Specimens[0].Z != -0.7 {
		t.Fatalf("expected first rose specimen coordinates, got %#v", rose.Specimens[0])
	}

	prompt := prompts.NewDeterministicComposer().Compose(brief)
	for _, fragment := range []string{"individual specimen positions", "rose-1", "x -4.10, z -0.70"} {
		if !strings.Contains(prompt, fragment) {
			t.Fatalf("expected composed prompt to contain %q\nprompt:\n%s", fragment, prompt)
		}
	}
}

func TestBuildDesignBriefIncludesTemplateExclusions(t *testing.T) {
	brief := prompts.BuildDesignBrief(catalog.DefaultDesignState(), catalog.DefaultPlants(), catalog.DefaultGardenTemplate(), domain.RuleEvaluation{})

	if len(brief.Constraints) == 0 || brief.Constraints[0].ID == "" {
		t.Fatalf("expected fixed backyard exclusions in brief, got %#v", brief.Constraints)
	}
}

func TestBuildDesignBriefDescribesSurfaces(t *testing.T) {
	brief := prompts.BuildDesignBrief(catalog.DefaultDesignState(), catalog.DefaultPlants(), catalog.DefaultGardenTemplate(), domain.RuleEvaluation{})

	if len(brief.Surfaces) != 1 || brief.Surfaces[0].ID != "stair-path" || brief.Surfaces[0].Kind != "path" {
		t.Fatalf("expected the builtin stair path surface in the brief, got %#v", brief.Surfaces)
	}
	stairs := brief.Surfaces[0]
	if stairs.Name != "中央台阶与平台" || stairs.WidthM != 1.9 || stairs.DepthM != 2.3 || stairs.AreaM2 != 4.31 {
		t.Fatalf("expected the hexagon footprint 1.9 × 2.3 (4.31 m²), got %#v", stairs)
	}
	if !strings.Contains(brief.Terrain, "a stone garden path about 1.9 m by 2.3 m") {
		t.Fatalf("expected the terrain sentence to describe the path, got %q", brief.Terrain)
	}
	var blocked *prompts.BriefConstraint
	for index := range brief.Constraints {
		if brief.Constraints[index].ID == "stair-path" {
			blocked = &brief.Constraints[index]
		}
	}
	if blocked == nil || blocked.Kind != "stone garden path" {
		t.Fatalf("expected the blocking path surface among the constraints, got %#v", brief.Constraints)
	}

	prompt := prompts.NewDeterministicComposer().Compose(brief)
	for _, fragment := range []string{"stone garden path", "- Preserve 中央台阶与平台 (stone garden path); do not place plants inside it.", "no deck"} {
		if !strings.Contains(prompt, fragment) {
			t.Fatalf("expected prompt to contain %q\nprompt:\n%s", fragment, prompt)
		}
	}
}

func TestComposeDropsNoDeckWhenADeckSurfaceExists(t *testing.T) {
	template := catalog.DefaultGardenTemplate()
	template.Surfaces = append(template.Surfaces,
		domain.SpatialArea{ID: "deck-1", Name: "木平台", Shape: "rectangle", Surface: "deck", X: 3, Z: 3, Width: 3, Depth: 2.4},
		domain.SpatialArea{ID: "lawn-1", Name: "草坪", Shape: "circle", Surface: "lawn", X: -3, Z: 3, Radius: 1},
	)

	brief := prompts.BuildDesignBrief(catalog.DefaultDesignState(), catalog.DefaultPlants(), template, domain.RuleEvaluation{})
	prompt := prompts.NewDeterministicComposer().Compose(brief)

	if strings.Contains(prompt, "no deck") {
		t.Fatalf("expected the deck ban to be lifted when the plan has a deck\nprompt:\n%s", prompt)
	}
	for _, fragment := range []string{"a wooden deck about 3.0 m by 2.4 m", "a lawn about 2.0 m by 2.0 m", "- Preserve 木平台 (wooden deck); do not place plants inside it.", "no people, no pool, no pergola"} {
		if !strings.Contains(prompt, fragment) {
			t.Fatalf("expected prompt to contain %q\nprompt:\n%s", fragment, prompt)
		}
	}
	for _, constraint := range brief.Constraints {
		if constraint.ID == "lawn-1" {
			t.Fatalf("lawn does not block planting and must not be a constraint: %#v", constraint)
		}
	}
	if len(brief.Surfaces) != 3 || brief.Surfaces[2].AreaM2 != 3.14 {
		t.Fatalf("expected all three surfaces with rounded areas, got %#v", brief.Surfaces)
	}
}
