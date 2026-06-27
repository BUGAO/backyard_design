package api_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"backyard-design/internal/api"
	"backyard-design/internal/store"
)

func TestAPICreatesEvaluatesAndVersionsDesign(t *testing.T) {
	s, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	server := httptest.NewServer(api.NewRouter(s))
	defer server.Close()

	resp, err := http.Post(server.URL+"/api/designs", "application/json", bytes.NewBufferString(`{"name":"Test design"}`))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201, got %d", resp.StatusCode)
	}
	var created struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&created); err != nil {
		t.Fatal(err)
	}
	if created.ID == "" {
		t.Fatal("expected design id")
	}

	evaluateResp, err := http.Post(server.URL+"/api/designs/"+created.ID+"/evaluate", "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer evaluateResp.Body.Close()
	if evaluateResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 from evaluate, got %d", evaluateResp.StatusCode)
	}

	versionResp, err := http.Post(server.URL+"/api/designs/"+created.ID+"/versions", "application/json", bytes.NewBufferString(`{"name":"Version 1","notes":"looks balanced"}`))
	if err != nil {
		t.Fatal(err)
	}
	defer versionResp.Body.Close()
	if versionResp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 from version create, got %d", versionResp.StatusCode)
	}
	var version struct {
		ID     string `json:"id"`
		Prompt string `json:"prompt"`
	}
	if err := json.NewDecoder(versionResp.Body).Decode(&version); err != nil {
		t.Fatal(err)
	}
	if version.ID == "" || version.Prompt == "" {
		t.Fatalf("expected version with prompt, got %#v", version)
	}
}
