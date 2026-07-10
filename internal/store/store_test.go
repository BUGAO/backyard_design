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

func TestStorePersistsReviewedImageValidations(t *testing.T) {
	s, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	design, err := s.CreateDesign("Validation", catalog.DefaultDesignState())
	if err != nil {
		t.Fatal(err)
	}
	version, err := s.CreateVersion(design.ID, "Version", design.State, "prompt", "notes")
	if err != nil {
		t.Fatal(err)
	}
	saved, err := s.CreateImageValidationWithReview(version.ID, "manual-url", "saved", "https://example.test/garden.png", "layout matches", []string{"layout", "scale"}, "matches")
	if err != nil {
		t.Fatal(err)
	}
	if saved.Verdict != "matches" || len(saved.Tags) != 2 {
		t.Fatalf("expected reviewed validation, got %#v", saved)
	}
	validations, err := s.ListImageValidations(version.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(validations) != 1 || validations[0].ID != saved.ID || validations[0].Verdict != "matches" {
		t.Fatalf("expected persisted validation, got %#v", validations)
	}
}

func TestStoreUpdatesVersionPrompt(t *testing.T) {
	s, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	design, err := s.CreateDesign("Prompt", catalog.DefaultDesignState())
	if err != nil {
		t.Fatal(err)
	}
	version, err := s.CreateVersion(design.ID, "Version", design.State, "initial prompt", "")
	if err != nil {
		t.Fatal(err)
	}
	updated, err := s.UpdateVersionPrompt(version.ID, "refined prompt")
	if err != nil {
		t.Fatal(err)
	}
	if updated.Prompt != "refined prompt" {
		t.Fatalf("expected updated prompt, got %#v", updated)
	}
}
