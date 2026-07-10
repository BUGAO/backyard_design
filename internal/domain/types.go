package domain

import "time"

type PlantSelection struct {
	PlantID   string          `json:"plantId"`
	ZoneID    string          `json:"zoneId"`
	X         float64         `json:"x"`
	Z         float64         `json:"z"`
	Count     int             `json:"count"`
	Color     string          `json:"color"`
	Enabled   bool            `json:"enabled"`
	Specimens []PlantSpecimen `json:"specimens,omitempty"`
}

type PlantSpecimen struct {
	ID string  `json:"id"`
	X  float64 `json:"x"`
	Z  float64 `json:"z"`
}

type CustomPlant struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Type   string `json:"type"`
	ZoneID string `json:"zoneId"`
	Count  int    `json:"count"`
	Color  string `json:"color"`
	Light  string `json:"light"`
	Water  string `json:"water"`
	PH     string `json:"ph"`
}

type DesignState struct {
	TemplateID   string           `json:"templateId"`
	Plants       []PlantSelection `json:"plants"`
	CustomPlants []CustomPlant    `json:"customPlants"`
	Style        DesignStyle      `json:"style"`
}

type DesignStyle struct {
	Mood          string `json:"mood"`
	Palette       string `json:"palette"`
	Maintenance   string `json:"maintenance"`
	ImageView     string `json:"imageView"`
	HardscapeNote string `json:"hardscapeNote"`
}

type PlantProfile struct {
	ID             string   `json:"id"`
	CommonName     string   `json:"commonName"`
	Label          string   `json:"label"`
	Light          string   `json:"light"`
	Water          string   `json:"water"`
	PH             string   `json:"ph"`
	HeightClass    string   `json:"heightClass"`
	SpreadClass    string   `json:"spreadClass"`
	InterestMonths []int    `json:"interestMonths"`
	Maintenance    string   `json:"maintenance"`
	SuitableZones  []string `json:"suitableZones"`
	Notes          string   `json:"notes"`
	MatureHeightM  float64  `json:"matureHeightM"`
	MatureSpreadM  float64  `json:"matureSpreadM"`
	SpacingM       float64  `json:"spacingM"`
	CostLow        float64  `json:"costLow"`
	CostHigh       float64  `json:"costHigh"`
}

type SpatialArea struct {
	ID     string  `json:"id"`
	ZoneID string  `json:"zoneId,omitempty"`
	Name   string  `json:"name"`
	Shape  string  `json:"shape"`
	X      float64 `json:"x"`
	Z      float64 `json:"z"`
	Width  float64 `json:"width,omitempty"`
	Depth  float64 `json:"depth,omitempty"`
	Radius float64 `json:"radius,omitempty"`
}

type SpatialLocation struct {
	ZoneID    string `json:"zoneId,omitempty"`
	FeatureID string `json:"featureId,omitempty"`
}

type GardenZone struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Light       string   `json:"light"`
	Water       string   `json:"water"`
	PH          string   `json:"ph"`
	Constraints []string `json:"constraints"`
}

type GardenTemplate struct {
	ID             string        `json:"id"`
	Name           string        `json:"name"`
	Description    string        `json:"description"`
	Zones          []GardenZone  `json:"zones"`
	PlantableAreas []SpatialArea `json:"plantableAreas"`
	ExclusionAreas []SpatialArea `json:"exclusionAreas"`
}

type RuleMessage struct {
	Code               string   `json:"code"`
	Severity           string   `json:"severity"`
	Message            string   `json:"message"`
	RelatedPlantIDs    []string `json:"relatedPlantIds,omitempty"`
	RelatedSpecimenIDs []string `json:"relatedSpecimenIds,omitempty"`
	RelatedFeatureIDs  []string `json:"relatedFeatureIds,omitempty"`
}

type RuleEvaluation struct {
	OverallScore    int            `json:"overallScore"`
	CategoryScores  map[string]int `json:"categoryScores"`
	HardWarnings    []RuleMessage  `json:"hardWarnings"`
	SoftSuggestions []RuleMessage  `json:"softSuggestions"`
	Summary         string         `json:"summary"`
}

type Design struct {
	ID        string      `json:"id"`
	Name      string      `json:"name"`
	State     DesignState `json:"state"`
	CreatedAt time.Time   `json:"createdAt"`
	UpdatedAt time.Time   `json:"updatedAt"`
}

type DesignVersion struct {
	ID         string         `json:"id"`
	DesignID   string         `json:"designId"`
	Name       string         `json:"name"`
	Snapshot   DesignState    `json:"snapshot"`
	Evaluation RuleEvaluation `json:"evaluation"`
	Prompt     string         `json:"prompt"`
	Notes      string         `json:"notes"`
	CreatedAt  time.Time      `json:"createdAt"`
}

type ImageValidation struct {
	ID        string    `json:"id"`
	VersionID string    `json:"versionId"`
	Provider  string    `json:"provider"`
	Status    string    `json:"status"`
	ImageURL  string    `json:"imageUrl"`
	Note      string    `json:"note"`
	RawMeta   string    `json:"rawMeta"`
	Tags      []string  `json:"tags"`
	Verdict   string    `json:"verdict"`
	CreatedAt time.Time `json:"createdAt"`
}

type PlantingPackItem struct {
	PlantID             string  `json:"plantId"`
	Name                string  `json:"name"`
	Count               int     `json:"count"`
	ZoneID              string  `json:"zoneId"`
	RecommendedSpacingM float64 `json:"recommendedSpacingM"`
	ActualSpacingM      float64 `json:"actualSpacingM"`
	CostLow             float64 `json:"costLow"`
	CostHigh            float64 `json:"costHigh"`
	InstallationNote    string  `json:"installationNote"`
}

type PlantingPack struct {
	Advisory      bool               `json:"advisory"`
	Warnings      []string           `json:"warnings"`
	Items         []PlantingPackItem `json:"items"`
	TotalCostLow  float64            `json:"totalCostLow"`
	TotalCostHigh float64            `json:"totalCostHigh"`
}

func DefaultDesignState() DesignState {
	return DesignState{
		TemplateID: "south-backyard-v1",
		Plants: []PlantSelection{
			{PlantID: "hydrangea", ZoneID: "plum-shade", X: -0.7, Z: -1.65, Count: 3, Color: "#e8b9c8", Enabled: true, Specimens: []PlantSpecimen{{ID: "hydrangea-1", X: -1.3, Z: -1.15}, {ID: "hydrangea-2", X: -1.5, Z: -2.6}, {ID: "hydrangea-3", X: 0.7, Z: -1.2}}},
			{PlantID: "rose", ZoneID: "sunny-side-beds", X: -4.28, Z: -0.7, Count: 4, Color: "#d96f85", Enabled: true, Specimens: []PlantSpecimen{{ID: "rose-1", X: -5, Z: -1.3}, {ID: "rose-2", X: -3.55, Z: -1.3}, {ID: "rose-3", X: -5, Z: -0.1}, {ID: "rose-4", X: -3.55, Z: -0.1}}},
			{PlantID: "peony", ZoneID: "sunny-side-beds", X: 3.2, Z: -0.55, Count: 6, Color: "#f0d7d2", Enabled: true, Specimens: []PlantSpecimen{{ID: "peony-1", X: 2, Z: -1.05}, {ID: "peony-2", X: 3.2, Z: -1.05}, {ID: "peony-3", X: 4.4, Z: -1.05}, {ID: "peony-4", X: 2, Z: -0.05}, {ID: "peony-5", X: 3.2, Z: -0.05}, {ID: "peony-6", X: 4.4, Z: -0.05}}},
			{PlantID: "evergreen", ZoneID: "fence-evergreen", X: -0.17, Z: -3.5, Count: 8, Color: "#31543a", Enabled: true, Specimens: []PlantSpecimen{{ID: "evergreen-1", X: -5.4, Z: -3.5}, {ID: "evergreen-2", X: -4, Z: -3.5}, {ID: "evergreen-3", X: -2.5, Z: -3.5}, {ID: "evergreen-4", X: 0, Z: -3.5}, {ID: "evergreen-5", X: 1.5, Z: -3.5}, {ID: "evergreen-6", X: 3, Z: -3.5}, {ID: "evergreen-7", X: 4.3, Z: -3.5}, {ID: "evergreen-8", X: 5.6, Z: -3.5}}},
			{PlantID: "perennial", ZoneID: "retaining-wall-edge", X: 0, Z: 1.15, Count: 18, Color: "#8f7bb7", Enabled: true, Specimens: []PlantSpecimen{{ID: "perennial-1", X: -5.4, Z: 1.15}, {ID: "perennial-2", X: -4.85, Z: 1.15}, {ID: "perennial-3", X: -4.3, Z: 1.15}, {ID: "perennial-4", X: -3.75, Z: 1.15}, {ID: "perennial-5", X: -3.2, Z: 1.15}, {ID: "perennial-6", X: -2.65, Z: 1.15}, {ID: "perennial-7", X: -2.1, Z: 1.15}, {ID: "perennial-8", X: -1.55, Z: 1.15}, {ID: "perennial-9", X: -1, Z: 1.15}, {ID: "perennial-10", X: 1, Z: 1.15}, {ID: "perennial-11", X: 1.55, Z: 1.15}, {ID: "perennial-12", X: 2.1, Z: 1.15}, {ID: "perennial-13", X: 2.65, Z: 1.15}, {ID: "perennial-14", X: 3.2, Z: 1.15}, {ID: "perennial-15", X: 3.75, Z: 1.15}, {ID: "perennial-16", X: 4.3, Z: 1.15}, {ID: "perennial-17", X: 4.85, Z: 1.15}, {ID: "perennial-18", X: 5.4, Z: 1.15}}},
			{PlantID: "grass", ZoneID: "lower-lawn-edge", X: -0.05, Z: 3.2, Count: 10, Color: "#c5a36b", Enabled: true, Specimens: []PlantSpecimen{{ID: "grass-1", X: -5, Z: 3.2}, {ID: "grass-2", X: -3.9, Z: 3.2}, {ID: "grass-3", X: -2.8, Z: 3.2}, {ID: "grass-4", X: -1.7, Z: 3.2}, {ID: "grass-5", X: -0.6, Z: 3.2}, {ID: "grass-6", X: 0.5, Z: 3.2}, {ID: "grass-7", X: 1.6, Z: 3.2}, {ID: "grass-8", X: 2.7, Z: 3.2}, {ID: "grass-9", X: 3.8, Z: 3.2}, {ID: "grass-10", X: 4.9, Z: 3.2}}},
		},
		CustomPlants: []CustomPlant{
			{ID: "custom-maple", Name: "Japanese maple", Type: "small tree", ZoneID: "plum-shade", Count: 1, Color: "#b34f5c", Light: "partial shade", Water: "medium", PH: "slightly acidic"},
		},
		Style: DesignStyle{
			Mood:          "warm, cozy, four-season cottage garden",
			Palette:       "soft pink, blush, cream, lavender-purple, layered greens, warm cedar, gray stone",
			Maintenance:   "moderate DIY maintenance",
			ImageView:     "wide straight-on front view from the lower lawn toward the retaining wall and upper planting terrace",
			HardscapeNote: "keep central stairs open; add tidy gravel and large-stone landing near the stairs",
		},
	}
}
