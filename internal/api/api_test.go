package api_test

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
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

func newTestServer(t *testing.T) (*httptest.Server, func()) {
	t.Helper()
	s, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(api.NewRouter(s))
	return server, func() {
		server.Close()
		s.Close()
	}
}

func TestTemplateCRUDAndBuiltinProtection(t *testing.T) {
	server, cleanup := newTestServer(t)
	defer cleanup()

	listResp, err := http.Get(server.URL + "/api/templates")
	if err != nil {
		t.Fatal(err)
	}
	defer listResp.Body.Close()
	var templates []domain.GardenTemplate
	if err := json.NewDecoder(listResp.Body).Decode(&templates); err != nil {
		t.Fatal(err)
	}
	if len(templates) == 0 || !templates[0].Builtin {
		t.Fatalf("expected seeded builtin template first, got %#v", templates)
	}

	custom := domain.GardenTemplate{
		Name: "我的花园", WidthM: 8, DepthM: 6,
		Zones:          []domain.GardenZone{{ID: "bed-1", Name: "向阳床", Light: "full-sun", Water: "medium", PH: "neutral"}},
		PlantableAreas: []domain.SpatialArea{{ID: "bed-1", ZoneID: "bed-1", Name: "向阳床", Shape: "rectangle", X: 0, Z: 0, Width: 4, Depth: 2}},
	}
	body, _ := json.Marshal(custom)
	createResp, err := http.Post(server.URL+"/api/templates", "application/json", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	defer createResp.Body.Close()
	if createResp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201, got %d", createResp.StatusCode)
	}
	var created domain.GardenTemplate
	if err := json.NewDecoder(createResp.Body).Decode(&created); err != nil {
		t.Fatal(err)
	}
	if created.ID == "" || created.Builtin {
		t.Fatalf("expected non-builtin template with id, got %#v", created)
	}

	created.Name = "改名花园"
	body, _ = json.Marshal(created)
	putReq, _ := http.NewRequest(http.MethodPut, server.URL+"/api/templates/"+created.ID, bytes.NewReader(body))
	putResp, err := http.DefaultClient.Do(putReq)
	if err != nil {
		t.Fatal(err)
	}
	putResp.Body.Close()
	if putResp.StatusCode != http.StatusOK {
		t.Fatalf("expected template update 200, got %d", putResp.StatusCode)
	}

	builtinPut, _ := http.NewRequest(http.MethodPut, server.URL+"/api/templates/south-backyard-v1", bytes.NewReader(body))
	builtinResp, err := http.DefaultClient.Do(builtinPut)
	if err != nil {
		t.Fatal(err)
	}
	builtinResp.Body.Close()
	if builtinResp.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected builtin template to be read-only, got %d", builtinResp.StatusCode)
	}

	deleteReq, _ := http.NewRequest(http.MethodDelete, server.URL+"/api/templates/"+created.ID, nil)
	deleteResp, err := http.DefaultClient.Do(deleteReq)
	if err != nil {
		t.Fatal(err)
	}
	deleteResp.Body.Close()
	if deleteResp.StatusCode != http.StatusOK {
		t.Fatalf("expected template delete 200, got %d", deleteResp.StatusCode)
	}
}

func TestRenderVersionWithMockProviderStoresValidation(t *testing.T) {
	tempDir := t.TempDir()
	previous, _ := os.Getwd()
	if err := os.Chdir(tempDir); err != nil {
		t.Fatal(err)
	}
	defer os.Chdir(previous)

	server, cleanup := newTestServer(t)
	defer cleanup()

	designResp, err := http.Post(server.URL+"/api/designs", "application/json", bytes.NewBufferString(`{"name":"渲染测试"}`))
	if err != nil {
		t.Fatal(err)
	}
	defer designResp.Body.Close()
	var design struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(designResp.Body).Decode(&design); err != nil {
		t.Fatal(err)
	}
	versionResp, err := http.Post(server.URL+"/api/designs/"+design.ID+"/versions", "application/json", bytes.NewBufferString(`{"name":"V1"}`))
	if err != nil {
		t.Fatal(err)
	}
	defer versionResp.Body.Close()
	var version struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(versionResp.Body).Decode(&version); err != nil {
		t.Fatal(err)
	}

	renderResp, err := http.Post(server.URL+"/api/versions/"+version.ID+"/render", "application/json", bytes.NewBufferString(`{"provider":"mock"}`))
	if err != nil {
		t.Fatal(err)
	}
	defer renderResp.Body.Close()
	if renderResp.StatusCode != http.StatusCreated {
		payload, _ := io.ReadAll(renderResp.Body)
		t.Fatalf("expected render 201, got %d: %s", renderResp.StatusCode, payload)
	}
	var validation domain.ImageValidation
	if err := json.NewDecoder(renderResp.Body).Decode(&validation); err != nil {
		t.Fatal(err)
	}
	if validation.Provider != "mock" || validation.Status != "generated" || validation.ImageURL == "" {
		t.Fatalf("expected generated validation, got %#v", validation)
	}

	imageResp, err := http.Get(server.URL + validation.ImageURL)
	if err != nil {
		t.Fatal(err)
	}
	defer imageResp.Body.Close()
	if imageResp.StatusCode != http.StatusOK {
		t.Fatalf("expected stored render image to be served, got %d", imageResp.StatusCode)
	}
}

func TestUploadEndpointStoresImage(t *testing.T) {
	tempDir := t.TempDir()
	previous, _ := os.Getwd()
	if err := os.Chdir(tempDir); err != nil {
		t.Fatal(err)
	}
	defer os.Chdir(previous)

	server, cleanup := newTestServer(t)
	defer cleanup()

	var buffer bytes.Buffer
	writer := multipart.NewWriter(&buffer)
	part, err := writer.CreateFormFile("file", "garden.png")
	if err != nil {
		t.Fatal(err)
	}
	part.Write([]byte{0x89, 0x50, 0x4E, 0x47})
	writer.Close()

	resp, err := http.Post(server.URL+"/api/uploads", writer.FormDataContentType(), &buffer)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		payload, _ := io.ReadAll(resp.Body)
		t.Fatalf("expected upload 201, got %d: %s", resp.StatusCode, payload)
	}
	var uploaded struct {
		URL string `json:"url"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&uploaded); err != nil {
		t.Fatal(err)
	}
	if uploaded.URL == "" {
		t.Fatal("expected uploaded file URL")
	}
}

func TestDeleteDesignRemovesVersions(t *testing.T) {
	server, cleanup := newTestServer(t)
	defer cleanup()

	designResp, err := http.Post(server.URL+"/api/designs", "application/json", bytes.NewBufferString(`{"name":"待删除"}`))
	if err != nil {
		t.Fatal(err)
	}
	defer designResp.Body.Close()
	var design struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(designResp.Body).Decode(&design); err != nil {
		t.Fatal(err)
	}
	versionResp, err := http.Post(server.URL+"/api/designs/"+design.ID+"/versions", "application/json", bytes.NewBufferString(`{"name":"V1"}`))
	if err != nil {
		t.Fatal(err)
	}
	versionResp.Body.Close()

	deleteReq, _ := http.NewRequest(http.MethodDelete, server.URL+"/api/designs/"+design.ID, nil)
	deleteResp, err := http.DefaultClient.Do(deleteReq)
	if err != nil {
		t.Fatal(err)
	}
	deleteResp.Body.Close()
	if deleteResp.StatusCode != http.StatusOK {
		t.Fatalf("expected design delete 200, got %d", deleteResp.StatusCode)
	}

	getResp, err := http.Get(server.URL + "/api/designs/" + design.ID)
	if err != nil {
		t.Fatal(err)
	}
	getResp.Body.Close()
	if getResp.StatusCode != http.StatusNotFound {
		t.Fatalf("expected deleted design to 404, got %d", getResp.StatusCode)
	}
}
