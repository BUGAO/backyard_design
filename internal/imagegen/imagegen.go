// Package imagegen renders garden design prompts into concept images.
// Providers are enabled by API keys in the environment:
//
//	gemini — GEMINI_API_KEY (or GOOGLE_API_KEY), model gemini-3.1-flash-image
//	openai — OPENAI_API_KEY, model gpt-image-2
//	mock   — always available, returns a locally generated placeholder PNG
//
// When Request.BaseImagePNG is set (a screenshot of the 3D scene), providers
// run image-to-image so the generated rendering keeps the spatial layout.
package imagegen

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"time"
)

type Request struct {
	Prompt       string
	BaseImagePNG []byte
}

type Result struct {
	ImagePNG []byte
	Model    string
	Note     string
}

type Provider interface {
	ID() string
	Name() string
	Available() bool
	Generate(Request) (Result, error)
}

func Providers() []Provider {
	return []Provider{GeminiProvider{}, OpenAIProvider{}, MockProvider{}}
}

func ByID(id string) (Provider, bool) {
	for _, provider := range Providers() {
		if provider.ID() == id {
			return provider, true
		}
	}
	return nil, false
}

var httpClient = &http.Client{Timeout: 180 * time.Second}

// —— Gemini ——

type GeminiProvider struct{}

func (GeminiProvider) ID() string   { return "gemini" }
func (GeminiProvider) Name() string { return "Google Gemini 图像" }

func (GeminiProvider) Available() bool { return geminiKey() != "" }

func geminiKey() string {
	if key := os.Getenv("GEMINI_API_KEY"); key != "" {
		return key
	}
	return os.Getenv("GOOGLE_API_KEY")
}

// Nano Banana 2 (2026); same generateContent API as its predecessors.
func geminiModel() string {
	if model := os.Getenv("GARDEN_GEMINI_IMAGE_MODEL"); model != "" {
		return model
	}
	return "gemini-3.1-flash-image"
}

func (p GeminiProvider) Generate(req Request) (Result, error) {
	if !p.Available() {
		return Result{}, fmt.Errorf("未配置 GEMINI_API_KEY，无法使用 Gemini 生成效果图")
	}
	parts := []map[string]any{{"text": req.Prompt}}
	if len(req.BaseImagePNG) > 0 {
		parts = append(parts, map[string]any{
			"inline_data": map[string]string{
				"mime_type": "image/png",
				"data":      base64.StdEncoding.EncodeToString(req.BaseImagePNG),
			},
		})
	}
	body, err := json.Marshal(map[string]any{
		"contents": []map[string]any{{"parts": parts}},
	})
	if err != nil {
		return Result{}, err
	}
	url := fmt.Sprintf("https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent", geminiModel())
	httpReq, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return Result{}, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-goog-api-key", geminiKey())
	resp, err := httpClient.Do(httpReq)
	if err != nil {
		return Result{}, err
	}
	defer resp.Body.Close()
	payload, err := io.ReadAll(resp.Body)
	if err != nil {
		return Result{}, err
	}
	if resp.StatusCode != http.StatusOK {
		return Result{}, fmt.Errorf("Gemini 请求失败（HTTP %d）：%s", resp.StatusCode, truncate(payload, 400))
	}
	var parsed struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					InlineData *struct {
						Data string `json:"data"`
					} `json:"inlineData"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := json.Unmarshal(payload, &parsed); err != nil {
		return Result{}, err
	}
	for _, candidate := range parsed.Candidates {
		for _, part := range candidate.Content.Parts {
			if part.InlineData != nil && part.InlineData.Data != "" {
				imageBytes, err := base64.StdEncoding.DecodeString(part.InlineData.Data)
				if err != nil {
					return Result{}, err
				}
				return Result{ImagePNG: imageBytes, Model: geminiModel()}, nil
			}
		}
	}
	return Result{}, fmt.Errorf("Gemini 未返回图像：%s", truncate(payload, 400))
}

// —— OpenAI ——

type OpenAIProvider struct{}

func (OpenAIProvider) ID() string      { return "openai" }
func (OpenAIProvider) Name() string    { return "OpenAI " + openAIModel() }
func (OpenAIProvider) Available() bool { return os.Getenv("OPENAI_API_KEY") != "" }

// gpt-image-1 shuts down on 2026-10-23; gpt-image-2 (2026-04) uses the same
// endpoints and response shape.
func openAIModel() string {
	if model := os.Getenv("GARDEN_OPENAI_IMAGE_MODEL"); model != "" {
		return model
	}
	return "gpt-image-2"
}

func (p OpenAIProvider) Generate(req Request) (Result, error) {
	if !p.Available() {
		return Result{}, fmt.Errorf("未配置 OPENAI_API_KEY，无法使用 OpenAI 生成效果图")
	}
	if len(req.BaseImagePNG) > 0 {
		return p.edit(req)
	}
	return p.create(req)
}

func (p OpenAIProvider) create(req Request) (Result, error) {
	body, err := json.Marshal(map[string]any{
		"model":  openAIModel(),
		"prompt": req.Prompt,
		"size":   "1536x1024",
	})
	if err != nil {
		return Result{}, err
	}
	httpReq, err := http.NewRequest(http.MethodPost, "https://api.openai.com/v1/images/generations", bytes.NewReader(body))
	if err != nil {
		return Result{}, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+os.Getenv("OPENAI_API_KEY"))
	return openAIImageResponse(httpReq)
}

func (p OpenAIProvider) edit(req Request) (Result, error) {
	var buffer bytes.Buffer
	writer := multipart.NewWriter(&buffer)
	if err := writer.WriteField("model", openAIModel()); err != nil {
		return Result{}, err
	}
	if err := writer.WriteField("prompt", req.Prompt); err != nil {
		return Result{}, err
	}
	part, err := writer.CreateFormFile("image", "scene.png")
	if err != nil {
		return Result{}, err
	}
	if _, err := part.Write(req.BaseImagePNG); err != nil {
		return Result{}, err
	}
	if err := writer.Close(); err != nil {
		return Result{}, err
	}
	httpReq, err := http.NewRequest(http.MethodPost, "https://api.openai.com/v1/images/edits", &buffer)
	if err != nil {
		return Result{}, err
	}
	httpReq.Header.Set("Content-Type", writer.FormDataContentType())
	httpReq.Header.Set("Authorization", "Bearer "+os.Getenv("OPENAI_API_KEY"))
	return openAIImageResponse(httpReq)
}

func openAIImageResponse(httpReq *http.Request) (Result, error) {
	resp, err := httpClient.Do(httpReq)
	if err != nil {
		return Result{}, err
	}
	defer resp.Body.Close()
	payload, err := io.ReadAll(resp.Body)
	if err != nil {
		return Result{}, err
	}
	if resp.StatusCode != http.StatusOK {
		return Result{}, fmt.Errorf("OpenAI 请求失败（HTTP %d）：%s", resp.StatusCode, truncate(payload, 400))
	}
	var parsed struct {
		Data []struct {
			B64JSON string `json:"b64_json"`
		} `json:"data"`
	}
	if err := json.Unmarshal(payload, &parsed); err != nil {
		return Result{}, err
	}
	if len(parsed.Data) == 0 || parsed.Data[0].B64JSON == "" {
		return Result{}, fmt.Errorf("OpenAI 未返回图像：%s", truncate(payload, 400))
	}
	imageBytes, err := base64.StdEncoding.DecodeString(parsed.Data[0].B64JSON)
	if err != nil {
		return Result{}, err
	}
	return Result{ImagePNG: imageBytes, Model: openAIModel()}, nil
}

// —— Mock ——

type MockProvider struct{}

func (MockProvider) ID() string      { return "mock" }
func (MockProvider) Name() string    { return "本地占位图（无 API 费用）" }
func (MockProvider) Available() bool { return true }

// Generate returns a locally rendered gradient placeholder so the full
// render-validate loop can be exercised without any API key.
func (MockProvider) Generate(req Request) (Result, error) {
	width, height := 768, 512
	canvas := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			sky := uint8(200 - y*60/height)
			canvas.Set(x, y, color.RGBA{R: uint8(120 + x*40/width), G: sky, B: uint8(140 - y*50/height), A: 255})
		}
	}
	var buffer bytes.Buffer
	if err := png.Encode(&buffer, canvas); err != nil {
		return Result{}, err
	}
	return Result{ImagePNG: buffer.Bytes(), Model: "mock", Note: "本地占位图，仅用于验证流程；配置 GEMINI_API_KEY 或 OPENAI_API_KEY 后可生成真实效果图。"}, nil
}

func truncate(payload []byte, limit int) string {
	if len(payload) <= limit {
		return string(payload)
	}
	return string(payload[:limit]) + "…"
}
