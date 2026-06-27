package imagegen

import (
	"fmt"
	"time"

	"backyard-design/internal/domain"
)

type Request struct {
	Version domain.DesignVersion `json:"version"`
	Prompt  string               `json:"prompt"`
}

type Result struct {
	Provider     string `json:"provider"`
	Status       string `json:"status"`
	ImageURL     string `json:"imageUrl"`
	CostEstimate string `json:"costEstimate"`
	RawMeta      string `json:"rawMeta"`
}

type Provider interface {
	Generate(Request) (Result, error)
}

type MockProvider struct{}

func (MockProvider) Generate(req Request) (Result, error) {
	return Result{
		Provider:     "mock",
		Status:       "ready",
		ImageURL:     fmt.Sprintf("mock://garden-validation/%s/%d", req.Version.ID, time.Now().Unix()),
		CostEstimate: "$0.00",
		RawMeta:      "Mock provider placeholder; use manual ChatGPT image generation for real validation.",
	}, nil
}
