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
		"central stairs",
		"mature plum tree",
		"Hydrangea",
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
	for _, fragment := range []string{"Design brief summary", "west", "Shrub rose", "Rule-aware constraints"} {
		if !strings.Contains(prompt, fragment) {
			t.Fatalf("expected composed prompt to contain %q\nprompt:\n%s", fragment, prompt)
		}
	}
}
