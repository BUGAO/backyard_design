package api

import (
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"backyard-design/internal/catalog"
	"backyard-design/internal/domain"
	"backyard-design/internal/imagegen"
	"backyard-design/internal/planting"
	"backyard-design/internal/prompts"
	"backyard-design/internal/rules"
	"backyard-design/internal/spatial"
	"backyard-design/internal/store"
)

const uploadsDir = "data/uploads"

type Server struct {
	store  *store.Store
	plants []domain.PlantProfile
}

func NewRouter(s *store.Store) http.Handler {
	if err := s.UpsertBuiltinTemplate(catalog.DefaultGardenTemplate()); err != nil {
		panic(fmt.Sprintf("seed builtin template: %v", err))
	}
	server := &Server{store: s, plants: catalog.DefaultPlants()}
	mux := http.NewServeMux()
	mux.HandleFunc("/api/health", server.health)
	mux.HandleFunc("/api/garden-template", server.builtinTemplateHandler)
	mux.HandleFunc("/api/templates", server.templatesHandler)
	mux.HandleFunc("/api/templates/", server.templateHandler)
	mux.HandleFunc("/api/plants", server.plantsHandler)
	mux.HandleFunc("/api/image-providers", server.imageProvidersHandler)
	mux.HandleFunc("/api/evaluate", server.evaluateState)
	mux.HandleFunc("/api/designs", server.designsHandler)
	mux.HandleFunc("/api/designs/", server.designHandler)
	mux.HandleFunc("/api/versions/", server.versionHandler)
	mux.HandleFunc("/api/uploads", server.uploadHandler)
	mux.Handle("/uploads/", http.StripPrefix("/uploads/", http.FileServer(http.Dir(uploadsDir))))
	return cors(mux)
}

// templateFor resolves the garden template a design state references,
// falling back to the builtin template.
func (s *Server) templateFor(state domain.DesignState) domain.GardenTemplate {
	if state.Layout != nil {
		layout := *state.Layout
		if layout.ID == "" {
			layout.ID = state.TemplateID
		}
		return layout
	}
	if state.TemplateID != "" {
		if template, err := s.store.GetTemplate(state.TemplateID); err == nil {
			return template
		}
	}
	return catalog.DefaultGardenTemplate()
}

// validateState rejects an inline layout that fails the template checks
// (polygon sanity, ids) so a bad autosave can never poison later evaluations.
func validateState(state domain.DesignState) error {
	if state.Layout == nil {
		return nil
	}
	return spatial.ValidateTemplate(*state.Layout)
}

// withEmbeddedLayout copies the resolved template into the state so the
// design owns its layout from the first save on (layout/design single
// document). The copy is no longer the catalog's builtin entry.
func (s *Server) withEmbeddedLayout(state domain.DesignState) domain.DesignState {
	if state.Layout != nil {
		return state
	}
	layout := s.templateFor(state)
	layout.Builtin = false
	state.Layout = &layout
	if state.TemplateID == "" {
		state.TemplateID = layout.ID
	}
	return state
}

func (s *Server) evaluateState(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var state domain.DesignState
	if err := json.NewDecoder(r.Body).Decode(&state); err != nil {
		writeError(w, http.StatusBadRequest, "无效的设计状态")
		return
	}
	if err := validateState(state); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, rules.Evaluate(state, s.plants, s.templateFor(state)))
}

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) builtinTemplateHandler(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, catalog.DefaultGardenTemplate())
}

func (s *Server) templatesHandler(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		templates, err := s.store.ListTemplates()
		writeResult(w, templates, err)
	case http.MethodPost:
		var template domain.GardenTemplate
		if err := json.NewDecoder(r.Body).Decode(&template); err != nil {
			writeError(w, http.StatusBadRequest, "无效的模板数据")
			return
		}
		if err := spatial.ValidateTemplate(template); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		created, err := s.store.CreateTemplate(template)
		writeResultWithStatus(w, http.StatusCreated, created, err)
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func (s *Server) templateHandler(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/api/templates/")
	if id == "" || strings.Contains(id, "/") {
		writeError(w, http.StatusNotFound, "未知的模板路由")
		return
	}
	switch r.Method {
	case http.MethodGet:
		template, err := s.store.GetTemplate(id)
		writeResult(w, template, err)
	case http.MethodPut:
		var template domain.GardenTemplate
		if err := json.NewDecoder(r.Body).Decode(&template); err != nil {
			writeError(w, http.StatusBadRequest, "无效的模板数据")
			return
		}
		if err := spatial.ValidateTemplate(template); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		updated, err := s.store.UpdateTemplate(id, template)
		writeResult(w, updated, err)
	case http.MethodDelete:
		err := s.store.DeleteTemplate(id)
		if err != nil {
			writeResult(w, nil, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func (s *Server) plantsHandler(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.plants)
}

func (s *Server) imageProvidersHandler(w http.ResponseWriter, r *http.Request) {
	type providerInfo struct {
		ID        string `json:"id"`
		Name      string `json:"name"`
		Available bool   `json:"available"`
	}
	infos := []providerInfo{}
	for _, provider := range imagegen.Providers() {
		infos = append(infos, providerInfo{ID: provider.ID(), Name: provider.Name(), Available: provider.Available()})
	}
	writeJSON(w, http.StatusOK, infos)
}

func (s *Server) designsHandler(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		designs, err := s.store.ListDesigns()
		writeResult(w, designs, err)
	case http.MethodPost:
		var req struct {
			Name       string              `json:"name"`
			TemplateID string              `json:"templateId"`
			State      *domain.DesignState `json:"state"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeError(w, http.StatusBadRequest, "无效的请求体")
			return
		}
		state := catalog.DefaultDesignState()
		if req.State != nil {
			state = *req.State
		} else if req.TemplateID != "" && req.TemplateID != "south-backyard-v1" {
			// A design on a custom template starts empty.
			state = domain.DesignState{TemplateID: req.TemplateID, Plants: []domain.PlantSelection{}, CustomPlants: []domain.CustomPlant{}, Style: catalog.DefaultDesignState().Style}
		}
		if err := validateState(state); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		design, err := s.store.CreateDesign(req.Name, s.withEmbeddedLayout(state))
		writeResultWithStatus(w, http.StatusCreated, design, err)
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func (s *Server) designHandler(w http.ResponseWriter, r *http.Request) {
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/api/designs/"), "/")
	if len(parts) == 0 || parts[0] == "" {
		writeError(w, http.StatusNotFound, "缺少设计 ID")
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
				writeError(w, http.StatusBadRequest, "无效的请求体")
				return
			}
			if err := validateState(req.State); err != nil {
				writeError(w, http.StatusBadRequest, err.Error())
				return
			}
			design, err := s.store.UpdateDesign(id, req.Name, req.State)
			writeResult(w, design, err)
		case http.MethodDelete:
			err := s.store.DeleteDesign(id)
			if err != nil {
				writeResult(w, nil, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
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
		writeJSON(w, http.StatusOK, rules.Evaluate(design.State, s.plants, s.templateFor(design.State)))
	case "versions":
		s.versionsForDesign(w, r, id)
	default:
		writeError(w, http.StatusNotFound, "未知的设计路由")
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
		template := s.templateFor(design.State)
		evaluation := rules.Evaluate(design.State, s.plants, template)
		prompt := prompts.BuildImagePrompt(design.State, s.plants, template, evaluation)
		version, err := s.store.CreateVersionWithEvaluation(designID, req.Name, design.State, evaluation, prompt, req.Notes)
		writeResultWithStatus(w, http.StatusCreated, version, err)
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func (s *Server) versionHandler(w http.ResponseWriter, r *http.Request) {
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/api/versions/"), "/")
	if len(parts) < 2 || parts[0] == "" {
		writeError(w, http.StatusNotFound, "缺少版本路由")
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
		writeJSON(w, http.StatusOK, prompts.BuildDesignBrief(version.Snapshot, s.plants, s.templateFor(version.Snapshot), version.Evaluation))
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
		writeJSON(w, http.StatusOK, planting.BuildPack(version.Snapshot, s.plants, s.templateFor(version.Snapshot), version.Evaluation))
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
				writeError(w, http.StatusBadRequest, "prompt 不能为空")
				return
			}
			version, err := s.store.UpdateVersionPrompt(versionID, req.Prompt)
			writeResult(w, version, err)
		default:
			w.WriteHeader(http.StatusMethodNotAllowed)
		}
	case "render":
		if r.Method != http.MethodPost {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		s.renderVersion(w, r, versionID)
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
			writeError(w, http.StatusBadRequest, "无效的请求体")
			return
		}
		if req.Provider == "" {
			req.Provider = "manual-note"
		}
		if req.Status == "" {
			req.Status = "saved"
		}
		if !validVerdict(req.Verdict) {
			writeError(w, http.StatusBadRequest, "无效的评审结论")
			return
		}
		if !validTags(req.Tags) {
			writeError(w, http.StatusBadRequest, "无效的差异标签")
			return
		}
		validation, err := s.store.CreateImageValidationWithReview(versionID, req.Provider, req.Status, req.ImageURL, req.Note, req.Tags, req.Verdict)
		writeResultWithStatus(w, http.StatusCreated, validation, err)
	default:
		writeError(w, http.StatusNotFound, "未知的版本路由")
	}
}

// renderVersion turns a version's prompt (plus an optional 3D scene
// screenshot as the img2img base) into a concept image and stores it as an
// image validation record.
func (s *Server) renderVersion(w http.ResponseWriter, r *http.Request, versionID string) {
	var req struct {
		Provider  string `json:"provider"`
		BaseImage string `json:"baseImage"`
		Prompt    string `json:"prompt"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "无效的请求体")
		return
	}
	version, err := s.store.GetVersion(versionID)
	if err != nil {
		writeResult(w, version, err)
		return
	}
	provider, ok := imagegen.ByID(req.Provider)
	if !ok {
		writeError(w, http.StatusBadRequest, "未知的图像服务："+req.Provider)
		return
	}
	if !provider.Available() {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("%s 未配置 API key，无法生成", provider.Name()))
		return
	}
	prompt := strings.TrimSpace(req.Prompt)
	if prompt == "" {
		prompt = version.Prompt
	}
	baseImage, err := decodeDataURL(req.BaseImage)
	if err != nil {
		writeError(w, http.StatusBadRequest, "无法解析 3D 场景截图："+err.Error())
		return
	}
	if len(baseImage) > 0 {
		prompt = "Transform this 3D garden layout screenshot into a photorealistic garden rendering. Keep every plant position, bed shape, path, and structure exactly where it is in the screenshot; only replace the simplified 3D shapes with realistic plants and materials.\n\n" + prompt
	}
	result, err := provider.Generate(imagegen.Request{Prompt: prompt, BaseImagePNG: baseImage})
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	if err := os.MkdirAll(uploadsDir, 0755); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	fileName := fmt.Sprintf("render_%s_%d.png", versionID, time.Now().UnixNano())
	if err := os.WriteFile(filepath.Join(uploadsDir, fileName), result.ImagePNG, 0644); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	note := fmt.Sprintf("由 %s 自动生成", result.Model)
	if result.Note != "" {
		note += "：" + result.Note
	}
	validation, err := s.store.CreateImageValidationWithReview(versionID, provider.ID(), "generated", "/uploads/"+fileName, note, nil, "")
	writeResultWithStatus(w, http.StatusCreated, validation, err)
}

// decodeDataURL accepts "data:image/png;base64,..." (or raw base64) and
// returns the decoded bytes; empty input returns nil bytes without error.
func decodeDataURL(value string) ([]byte, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, nil
	}
	if index := strings.Index(value, ","); index >= 0 && strings.HasPrefix(value, "data:") {
		value = value[index+1:]
	}
	return base64.StdEncoding.DecodeString(value)
}

func (s *Server) uploadHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	if err := r.ParseMultipartForm(20 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "无效的上传请求")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "缺少上传文件字段 file")
		return
	}
	defer file.Close()
	ext := strings.ToLower(filepath.Ext(header.Filename))
	allowed := map[string]bool{".png": true, ".jpg": true, ".jpeg": true, ".webp": true, ".gif": true}
	if !allowed[ext] {
		writeError(w, http.StatusBadRequest, "仅支持 png/jpg/webp/gif 图片")
		return
	}
	if err := os.MkdirAll(uploadsDir, 0755); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	fileName := fmt.Sprintf("upload_%d%s", time.Now().UnixNano(), ext)
	target, err := os.Create(filepath.Join(uploadsDir, fileName))
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer target.Close()
	if _, err := io.Copy(target, file); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"url": "/uploads/" + fileName})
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
			writeError(w, http.StatusNotFound, "未找到对应记录")
			return
		}
		if errors.Is(err, store.ErrBuiltinTemplate) {
			writeError(w, http.StatusBadRequest, "内置模板不可修改或删除，请另存为自定义模板")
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
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}
