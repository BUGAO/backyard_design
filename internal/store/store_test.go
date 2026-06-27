package store_test

import (
	"testing"

	"backyard-design/internal/catalog"
	"backyard-design/internal/store"
)

func TestStoreCreatesUpdatesAndVersionsDesigns(t *testing.T) {
	s, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()

	state := catalog.DefaultDesignState()
	design, err := s.CreateDesign("First pass", state)
	if err != nil {
		t.Fatal(err)
	}
	if design.ID == "" {
		t.Fatal("expected generated design id")
	}

	state.Plants[0].Count = 9
	updated, err := s.UpdateDesign(design.ID, "Hydrangea boost", state)
	if err != nil {
		t.Fatal(err)
	}
	if updated.State.Plants[0].Count != 9 {
		t.Fatalf("expected updated state, got %#v", updated.State.Plants[0])
	}

	version, err := s.CreateVersion(design.ID, "Version A", state, "prompt text", "notes")
	if err != nil {
		t.Fatal(err)
	}
	versions, err := s.ListVersions(design.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(versions) != 1 || versions[0].ID != version.ID {
		t.Fatalf("expected saved version, got %#v", versions)
	}
}
