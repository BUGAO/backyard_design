package spatial

import (
	"testing"

	"backyard-design/internal/catalog"
)

func TestResolvePositionClassifiesPlantableAndExcludedAreas(t *testing.T) {
	template := catalog.DefaultGardenTemplate()

	if got := ResolvePosition(template, -3.2, -0.5).ZoneID; got != "sunny-side-beds" {
		t.Fatalf("expected sunny side beds, got %q", got)
	}
	if got := ResolvePosition(template, 0, 0.8).FeatureID; got != "stair-path" {
		t.Fatalf("expected stair path exclusion, got %q", got)
	}
	if got := ResolvePosition(template, 0, -2).FeatureID; got != "plum-root-zone" {
		t.Fatalf("expected plum root exclusion, got %q", got)
	}
}
