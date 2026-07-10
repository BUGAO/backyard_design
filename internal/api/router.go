package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"backyard-design/internal/catalog"
	"backyard-design/internal/domain"
	"backyard-design/internal/imagegen"
	"backyard-design/internal/planting"
	"backyard-design/internal/prompts"
	"backyard-design/internal/rules"
	"backyard-design/internal/store"
)

type Server struct {
	store    *store.Store
	plants   []domain.PlantProfile
	template domain.GardenTemplate
	imageGen imagegen.Provider
}

func NewRouter(s *store.Store) http.Handler {
	server := &Server{store: s, plants: catalog.DefaultPlants(), template: catalog.DefaultGardenTemplate(), imageGen: imagegen.MockProvider{}}
	mux := http.NewServeMux()
	mux.HandleFunc("/api/health", server.health)
	mux.HandleFunc("/api/garden-template", server.templateHandler)
	mux.HandleFunc("/api/plants", server.plantsHandler)
	mux.HandleFunc("/api/evaluate", server.evaluateState)
	mux.HandleFunc("/api/designs", server.designsHandler)
	mux.HandleFunc("/api/designs/", server.designHandler)
	mux.HandleFunc("/api/versions/", server.versionHandler)
	mux.Handle("/uploads/", http.StripPrefix("/uploads/", http.FileServer(http.Dir("data/uploads"))))
	return cors(mux)
}

func (s *Server) evaluateState(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var state domain.DesignState
	if err := json.NewDecoder(r.Body).Decode(&state); err != nil {
		writeError(w, http.StatusBadRequest, "invalid design state")
		return
	}
	writeJSON(w, http.StatusOK, rules.Evaluate(state, s.plants, s.template))
}

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) templateHandler(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.template)
}

func (s *Server) plantsHandler(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.plants)
}

func (s *Server) designsHandler(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		designs, err := s.store.ListDesigns()
		writeResult(w, designs, err)
	case http.MethodPost:
		var req struct {
			Name  string              `json:"name"`
			State *domain.DesignState `json:"state"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeError(w, http.StatusBadRequest, "invalid JSON body")
			return
		}
		state := catalog.DefaultDesignState()
		if req.State != nil {
			state = *req.State
		}
		design, err := s.store.CreateDesign(req.Name, state)
		writeResultWithStatus(w, http.StatusCreated, design, err)
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func (s *Server) designHandler(w http.ResponseWriter, r *http.Request) {
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/api/designs/"), "/")
	if len(parts) == 0 || parts[0] == "" {
		writeError(w, http.StatusNotFound, "missing design id")
		return
	}
	id := parts[0]
	if len(parts) == 1 {
		switch r.Method {
		case http.MethodGet:
			design, err := s.store.GetDesign(id)
			writeResult(w, design, err)
		case http.MethodPut:
			var req struct {
				Name  string             `json:"name"`
				State domain.DesignState `json:"state"`
			}
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				writeError(w, http.StatusBadRequest, "invalid JSON body")
				return
			}
			design, err := s.store.UpdateDesign(id, req.Name, req.State)
			writeResult(w, design, err)
		default:
			w.WriteHeader(http.StatusMethodNotAllowed)
		}
		return
	}
	switch parts[1] {
	case "evaluate":
		design, err := s.store.GetDesign(id)
		if err != nil {
			writeResult(w, design, err)
			return
		}
		writeJSON(w, http.StatusOK, rules.Evaluate(design.State, s.plants, s.template))
	case "versions":
		s.versionsForDesign(w, r, id)
	default:
		writeError(w, http.StatusNotFound, "unknown design route")
	}
}

func (s *Server) versionsForDesign(w http.ResponseWriter, r *http.Request, designID string) {
	switch r.Method {
	case http.MethodGet:
		versions, err := s.store.ListVersions(designID)
		writeResult(w, versions, err)
	case http.MethodPost:
		var req struct {
			Name  string `json:"name"`
			Notes string `json:"notes"`
		}
		if r.Body != nil {
			_ = json.NewDecoder(r.Body).Decode(&req)
		}
		design, err := s.store.GetDesign(designID)
		if err != nil {
			writeResult(w, design, err)
			return
		}
		evaluation := rules.Evaluate(design.State, s.plants, s.template)
		prompt := prompts.BuildImagePrompt(design.State, s.plants, s.template, evaluation)
		version, err := s.store.CreateVersionWithEvaluation(designID, req.Name, design.State, evaluation, prompt, req.Notes)
		writeResultWithStatus(w, http.StatusCreated, version, err)
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func (s *Server) versionHandler(w http.ResponseWriter, r *http.Request) {
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/api/versions/"), "/")
	if len(parts) < 2 || parts[0] == "" {
		writeError(w, http.StatusNotFound, "missing version route")
		return
	}
	versionID := parts[0]
	switch parts[1] {
	case "brief":
		if r.Method != http.MethodGet {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		version, err := s.store.GetVersion(versionID)
		if err != nil {
			writeResult(w, version, err)
			return
		}
		writeJSON(w, http.StatusOK, prompts.BuildDesignBrief(version.Snapshot, s.plants, s.template, version.Evaluation))
	case "planting-pack":
		if r.Method != http.MethodGet {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		version, err := s.store.GetVersion(versionID)
		if err != nil {
			writeResult(w, version, err)
			return
		}
		writeJSON(w, http.StatusOK, planting.BuildPack(version.Snapshot, s.plants, s.template, version.Evaluation))
	case "prompt":
		switch r.Method {
		case http.MethodGet, http.MethodPost:
			version, err := s.store.GetVersion(versionID)
			if err != nil {
				writeResult(w, version, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]string{"prompt": version.Prompt})
		case http.MethodPut:
			var req struct {
				Prompt string `json:"prompt"`
			}
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Prompt) == "" {
				writeError(w, http.StatusBadRequest, "prompt is required")
				return
			}
			version, err := s.store.UpdateVersionPrompt(versionID, req.Prompt)
			writeResult(w, version, err)
		default:
			w.WriteHeader(http.StatusMethodNotAllowed)
		}
	case "image-validations":
		if r.Method == http.MethodGet {
			validations, err := s.store.ListImageValidations(versionID)
			writeResult(w, validations, err)
			return
		}
		if r.Method != http.MethodPost {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		var req struct {
			Provider string   `json:"provider"`
			Status   string   `json:"status"`
			ImageURL string   `json:"imageUrl"`
			Note     string   `json:"note"`
			Tags     []string `json:"tags"`
			Verdict  string   `json:"verdict"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeError(w, http.StatusBadRequest, "invalid JSON body")
			return
		}
		if req.Provider == "" {
			req.Provider = "manual-note"
		}
		if req.Status == "" {
			req.Status = "saved"
		}
		if !validVerdict(req.Verdict) {
			writeError(w, http.StatusBadRequest, "invalid validation verdict")
			return
		}
		if !validTags(req.Tags) {
			writeError(w, http.StatusBadRequest, "invalid validation tags")
			return
		}
		if req.Provider == "mock" {
			version, err := s.store.GetVersion(versionID)
			if err != nil {
				writeResult(w, version, err)
				return
			}
			result, err := s.imageGen.Generate(imagegen.Request{Version: version, Prompt: version.Prompt})
			if err != nil {
				writeError(w, http.StatusInternalServerError, err.Error())
				return
			}
			req.Status = result.Status
			req.ImageURL = result.ImageURL
			req.Note = result.CostEstimate
		}
		validation, err := s.store.CreateImageValidationWithReview(versionID, req.Provider, req.Status, req.ImageURL, req.Note, req.Tags, req.Verdict)
		writeResultWithStatus(w, http.StatusCreated, validation, err)
	default:
		writeError(w, http.StatusNotFound, "unknown version route")
	}
}

func validVerdict(value string) bool {
	return value == "" || value == "matches" || value == "needs-revision" || value == "reference-only"
}

func validTags(values []string) bool {
	allowed := map[string]bool{"layout": true, "scale": true, "plant-identity": true, "season": true, "hardscape": true}
	for _, value := range values {
		if !allowed[value] {
			return false
		}
	}
	return true
}

func writeResult(w http.ResponseWriter, value any, err error) {
	writeResultWithStatus(w, http.StatusOK, value, err)
}

func writeResultWithStatus(w http.ResponseWriter, status int, value any, err error) {
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, status, value)
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}
