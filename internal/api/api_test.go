package api_test

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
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

func TestTemplateAPIStoresPolygonAreasAndRejectsInvalidOnes(t *testing.T) {
	server, cleanup := newTestServer(t)
	defer cleanup()

	send := func(method, url string, template domain.GardenTemplate) (int, []byte) {
		t.Helper()
		body, err := json.Marshal(template)
		if err != nil {
			t.Fatal(err)
		}
		request, err := http.NewRequest(method, url, bytes.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		request.Header.Set("Content-Type", "application/json")
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		payload, _ := io.ReadAll(response.Body)
		return response.StatusCode, payload
	}
	errorMessage := func(payload []byte) string {
		var problem struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(payload, &problem)
		return problem.Error
	}
	bedPoints := [][2]float64{{-2, -1}, {2, -1}, {2.5, 0}, {2, 1}, {-2, 1}}
	pathPoints := [][2]float64{{-0.5, -3}, {0.5, -3}, {0.5, 3}, {-0.5, 3}}
	polygonTemplate := func() domain.GardenTemplate {
		return domain.GardenTemplate{
			Name: "多边形花园", WidthM: 8, DepthM: 6,
			Zones:          []domain.GardenZone{{ID: "bed-1", Name: "弧形床", Light: "full-sun", Water: "medium", PH: "neutral"}},
			PlantableAreas: []domain.SpatialArea{{ID: "bed-1", ZoneID: "bed-1", Name: "弧形床", Shape: "polygon", X: 0, Z: -1, Points: bedPoints}},
			Surfaces:       []domain.SpatialArea{{ID: "walk", Name: "小径", Shape: "polygon", Surface: "path", X: 0, Z: 0, Points: pathPoints}},
		}
	}

	status, payload := send(http.MethodPost, server.URL+"/api/templates", polygonTemplate())
	if status != http.StatusCreated {
		t.Fatalf("expected polygon template to be created, got %d: %s", status, payload)
	}
	var created domain.GardenTemplate
	if err := json.Unmarshal(payload, &created); err != nil {
		t.Fatal(err)
	}

	getResp, err := http.Get(server.URL + "/api/templates/" + created.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer getResp.Body.Close()
	raw, _ := io.ReadAll(getResp.Body)
	if getResp.StatusCode != http.StatusOK {
		t.Fatalf("expected stored template, got %d: %s", getResp.StatusCode, raw)
	}
	var stored domain.GardenTemplate
	if err := json.Unmarshal(raw, &stored); err != nil {
		t.Fatal(err)
	}
	if len(stored.PlantableAreas) != 1 || stored.PlantableAreas[0].Shape != "polygon" || len(stored.PlantableAreas[0].Points) != len(bedPoints) {
		t.Fatalf("expected the polygon bed to round-trip, got %#v", stored.PlantableAreas)
	}
	for index, point := range bedPoints {
		if stored.PlantableAreas[0].Points[index] != point {
			t.Fatalf("expected point %d to equal %v, got %v", index, point, stored.PlantableAreas[0].Points[index])
		}
	}
	if len(stored.Surfaces) != 1 || stored.Surfaces[0].Surface != "path" || len(stored.Surfaces[0].Points) != 4 || stored.Surfaces[0].Points[3] != pathPoints[3] {
		t.Fatalf("expected the path surface to round-trip, got %#v", stored.Surfaces)
	}
	for _, fragment := range []string{`"points":[[-2,-1],[2,-1],[2.5,0],[2,1],[-2,1]]`, `"surfaces":[`, `"surface":"path"`} {
		if !strings.Contains(string(raw), fragment) {
			t.Fatalf("expected JSON to contain %s, got %s", fragment, raw)
		}
	}

	twoPoints := polygonTemplate()
	twoPoints.PlantableAreas[0].Points = bedPoints[:2]
	if status, payload := send(http.MethodPost, server.URL+"/api/templates", twoPoints); status != http.StatusBadRequest || !strings.Contains(errorMessage(payload), "至少需要 3 个顶点") {
		t.Fatalf("expected a two-point polygon to be rejected with a Chinese message, got %d: %s", status, payload)
	}

	bowTie := polygonTemplate()
	bowTie.PlantableAreas[0].Points = [][2]float64{{0, 0}, {2, 2}, {2, 0}, {0, 2}}
	if status, payload := send(http.MethodPut, server.URL+"/api/templates/"+created.ID, bowTie); status != http.StatusBadRequest || !strings.Contains(errorMessage(payload), "边不能相交") {
		t.Fatalf("expected a self-intersecting polygon to be rejected on update, got %d: %s", status, payload)
	}

	unknownSurface := polygonTemplate()
	unknownSurface.Surfaces[0].Surface = "asphalt"
	if status, payload := send(http.MethodPost, server.URL+"/api/templates", unknownSurface); status != http.StatusBadRequest || !strings.Contains(errorMessage(payload), "类型") {
		t.Fatalf("expected an unknown surface material to be rejected, got %d: %s", status, payload)
	}

	// The stored template is untouched by the rejected update.
	afterResp, err := http.Get(server.URL + "/api/templates/" + created.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer afterResp.Body.Close()
	var after domain.GardenTemplate
	if err := json.NewDecoder(afterResp.Body).Decode(&after); err != nil {
		t.Fatal(err)
	}
	if len(after.PlantableAreas[0].Points) != len(bedPoints) {
		t.Fatalf("expected the rejected update to leave the template unchanged, got %#v", after.PlantableAreas)
	}
}

func TestBuiltinTemplateExposesStairPathAsSurface(t *testing.T) {
	server, cleanup := newTestServer(t)
	defer cleanup()

	for _, route := range []string{"/api/garden-template", "/api/templates/south-backyard-v1"} {
		response, err := http.Get(server.URL + route)
		if err != nil {
			t.Fatal(err)
		}
		var template domain.GardenTemplate
		err = json.NewDecoder(response.Body).Decode(&template)
		response.Body.Close()
		if err != nil {
			t.Fatal(err)
		}
		if len(template.Surfaces) != 1 || template.Surfaces[0].ID != "stair-path" || template.Surfaces[0].Surface != "path" || len(template.Surfaces[0].Points) != 6 {
			t.Fatalf("%s: expected the stair path as a six-point path surface, got %#v", route, template.Surfaces)
		}
		for _, area := range template.ExclusionAreas {
			if area.ID == "stair-path" {
				t.Fatalf("%s: expected the stair path to leave the exclusion list", route)
			}
		}
	}
}

// Layout/design single document: a design owns a private copy of its layout,
// evaluation follows that copy, the catalog template stays untouched, and a
// broken inline layout is rejected before it can be stored.
func TestDesignOwnsItsLayoutAsASingleDocument(t *testing.T) {
	s, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	server := httptest.NewServer(api.NewRouter(s))
	defer server.Close()

	resp, err := http.Post(server.URL+"/api/designs", "application/json", bytes.NewBufferString(`{"name":"单文档"}`))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201, got %d", resp.StatusCode)
	}
	var created domain.Design
	if err := json.NewDecoder(resp.Body).Decode(&created); err != nil {
		t.Fatal(err)
	}
	if created.State.Layout == nil {
		t.Fatal("expected the new design to embed its layout")
	}
	if created.State.Layout.ID != "south-backyard-v1" || created.State.Layout.Builtin {
		t.Fatalf("expected a non-builtin private copy of the builtin template, got id=%q builtin=%v", created.State.Layout.ID, created.State.Layout.Builtin)
	}
	hasStairPath := func(layout *domain.GardenTemplate) bool {
		for _, surface := range layout.Surfaces {
			if surface.ID == "stair-path" {
				return true
			}
		}
		return false
	}
	if !hasStairPath(created.State.Layout) {
		t.Fatal("expected the embedded layout to carry the builtin stair path")
	}

	// A plant on the stair path is a hard warning while the private layout keeps the path…
	state := created.State
	state.Plants = append(state.Plants, domain.PlantSelection{ID: "camellia", PlantID: "camellia", X: 0, Z: 0.65, Count: 1, Color: "#c85a7a", Enabled: true, Specimens: []domain.PlantSpecimen{{ID: "camellia-1", X: 0, Z: 0.65}}})
	putDesign := func(state domain.DesignState) *http.Response {
		body, _ := json.Marshal(map[string]any{"name": "单文档", "state": state})
		req, _ := http.NewRequest(http.MethodPut, server.URL+"/api/designs/"+created.ID, bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		putResp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		return putResp
	}
	hasPathClearance := func() bool {
		evalResp, err := http.Post(server.URL+"/api/designs/"+created.ID+"/evaluate", "application/json", nil)
		if err != nil {
			t.Fatal(err)
		}
		defer evalResp.Body.Close()
		var evaluation domain.RuleEvaluation
		if err := json.NewDecoder(evalResp.Body).Decode(&evaluation); err != nil {
			t.Fatal(err)
		}
		for _, warning := range evaluation.HardWarnings {
			if warning.Code == "path_clearance" {
				return true
			}
		}
		return false
	}
	putResp := putDesign(state)
	putResp.Body.Close()
	if putResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 from design update, got %d", putResp.StatusCode)
	}
	if !hasPathClearance() {
		t.Fatal("expected a path_clearance warning while the private layout still has the stair path")
	}

	// …and disappears once the design's own layout drops the path — without touching the catalog template.
	layout := *created.State.Layout
	layout.Surfaces = nil
	state.Layout = &layout
	putResp = putDesign(state)
	putResp.Body.Close()
	if putResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 from design update, got %d", putResp.StatusCode)
	}
	if hasPathClearance() {
		t.Fatal("expected no path_clearance warning after the design removed the path from its own layout")
	}
	templateResp, err := http.Get(server.URL + "/api/templates/south-backyard-v1")
	if err != nil {
		t.Fatal(err)
	}
	defer templateResp.Body.Close()
	var builtin domain.GardenTemplate
	if err := json.NewDecoder(templateResp.Body).Decode(&builtin); err != nil {
		t.Fatal(err)
	}
	if !hasStairPath(&builtin) || !builtin.Builtin {
		t.Fatal("editing a design's private layout must not modify the builtin template")
	}

	// Versions snapshot the layout with the plants.
	versionResp, err := http.Post(server.URL+"/api/designs/"+created.ID+"/versions", "application/json", bytes.NewBufferString(`{"name":"v1"}`))
	if err != nil {
		t.Fatal(err)
	}
	defer versionResp.Body.Close()
	var version domain.DesignVersion
	if err := json.NewDecoder(versionResp.Body).Decode(&version); err != nil {
		t.Fatal(err)
	}
	if version.Snapshot.Layout == nil || hasStairPath(version.Snapshot.Layout) {
		t.Fatal("expected the version snapshot to carry the design's private layout (without the path)")
	}

	// An invalid inline layout is rejected.
	broken := *created.State.Layout
	broken.Surfaces = []domain.SpatialArea{{ID: "bad", Name: "坏小径", Shape: "polygon", Surface: "path", Points: [][2]float64{{0, 0}, {1, 1}}}}
	state.Layout = &broken
	putResp = putDesign(state)
	putResp.Body.Close()
	if putResp.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 for an invalid inline layout, got %d", putResp.StatusCode)
	}
	evalBody, _ := json.Marshal(state)
	evalResp, err := http.Post(server.URL+"/api/evaluate", "application/json", bytes.NewReader(evalBody))
	if err != nil {
		t.Fatal(err)
	}
	evalResp.Body.Close()
	if evalResp.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 from /api/evaluate for an invalid inline layout, got %d", evalResp.StatusCode)
	}
}
