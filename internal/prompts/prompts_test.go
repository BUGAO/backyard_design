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
