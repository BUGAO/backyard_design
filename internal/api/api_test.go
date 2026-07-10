package api_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"backyard-design/internal/api"
	"backyard-design/internal/domain"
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

func TestAPIListsEmptyDesignsAsJSONArray(t *testing.T) {
	s, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	server := httptest.NewServer(api.NewRouter(s))
	defer server.Close()

	response, err := http.Get(server.URL + "/api/designs")
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	var designs []json.RawMessage
	if err := json.NewDecoder(response.Body).Decode(&designs); err != nil {
		t.Fatal(err)
	}
	if designs == nil {
		t.Fatal("expected an empty JSON array instead of null")
	}
	design, err := s.CreateDesign("Empty versions", domain.DefaultDesignState())
	if err != nil {
		t.Fatal(err)
	}
	versionsResponse, err := http.Get(server.URL + "/api/designs/" + design.ID + "/versions")
	if err != nil {
		t.Fatal(err)
	}
	defer versionsResponse.Body.Close()
	var versions []json.RawMessage
	if err := json.NewDecoder(versionsResponse.Body).Decode(&versions); err != nil {
		t.Fatal(err)
	}
	if versions == nil {
		t.Fatal("expected an empty versions array instead of null")
	}
}

func TestAPIServesVersionBriefValidationAndPlantingPack(t *testing.T) {
	s, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	server := httptest.NewServer(api.NewRouter(s))
	defer server.Close()

	created, err := http.Post(server.URL+"/api/designs", "application/json", bytes.NewBufferString(`{"name":"Test design"}`))
	if err != nil {
		t.Fatal(err)
	}
	defer created.Body.Close()
	var design struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(created.Body).Decode(&design); err != nil {
		t.Fatal(err)
	}
	versionResponse, err := http.Post(server.URL+"/api/designs/"+design.ID+"/versions", "application/json", bytes.NewBufferString(`{"name":"Review"}`))
	if err != nil {
		t.Fatal(err)
	}
	defer versionResponse.Body.Close()
	var version struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(versionResponse.Body).Decode(&version); err != nil {
		t.Fatal(err)
	}

	validationResponse, err := http.Post(server.URL+"/api/versions/"+version.ID+"/image-validations", "application/json", bytes.NewBufferString(`{"provider":"manual-url","imageUrl":"https://example.test/garden.png","verdict":"matches","tags":["layout"]}`))
	if err != nil {
		t.Fatal(err)
	}
	defer validationResponse.Body.Close()
	if validationResponse.StatusCode != http.StatusCreated {
		t.Fatalf("expected validation created, got %d", validationResponse.StatusCode)
	}

	for _, route := range []string{"brief", "image-validations", "planting-pack"} {
		response, err := http.Get(server.URL + "/api/versions/" + version.ID + "/" + route)
		if err != nil {
			t.Fatal(err)
		}
		if response.StatusCode != http.StatusOK {
			response.Body.Close()
			t.Fatalf("expected %s to return 200, got %d", route, response.StatusCode)
		}
		response.Body.Close()
	}
}
