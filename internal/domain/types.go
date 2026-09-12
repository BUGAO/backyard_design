package domain

import (
	"strings"
	"time"
)

// PlantSelection is one planting group. A species may appear in several
// groups: ID identifies the group (designs saved before group ids carry none,
// and the frontend then treats the group id as equal to PlantID), PlantID is
// the species.
type PlantSelection struct {
	ID        string          `json:"id,omitempty"`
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

// CustomPlant is a user-defined plant profile owned by a design. When a
// PlantSelection references its ID, it participates in rule evaluation like a
// catalog plant via Profile().
type CustomPlant struct {
	ID             string  `json:"id"`
	Name           string  `json:"name"`
	Type           string  `json:"type"`
	ZoneID         string  `json:"zoneId"`
	Count          int     `json:"count"`
	Color          string  `json:"color"`
	Light          string  `json:"light"`
	Water          string  `json:"water"`
	PH             string  `json:"ph"`
	Maintenance    string  `json:"maintenance"`
	MatureHeightM  float64 `json:"matureHeightM"`
	MatureSpreadM  float64 `json:"matureSpreadM"`
	SpacingM       float64 `json:"spacingM"`
	InterestMonths []int   `json:"interestMonths"`
	Evergreen      bool    `json:"evergreen"`
}

func (c CustomPlant) Profile() PlantProfile {
	profile := PlantProfile{
		ID:             c.ID,
		CommonName:     c.Name,
		Label:          c.Name,
		Type:           defaultValue(c.Type, "shrub"),
		Light:          normalizeEnum(c.Light),
		Water:          normalizeEnum(c.Water),
		PH:             normalizeEnum(c.PH),
		Maintenance:    defaultValue(c.Maintenance, "medium"),
		InterestMonths: c.InterestMonths,
		Evergreen:      c.Evergreen,
		MatureHeightM:  c.MatureHeightM,
		MatureSpreadM:  c.MatureSpreadM,
		SpacingM:       c.SpacingM,
		Custom:         true,
		Notes:          "自定义植物：习性数据由用户提供，未经目录校验。",
	}
	if profile.MatureSpreadM <= 0 {
		profile.MatureSpreadM = 0.6
	}
	if profile.SpacingM <= 0 {
		profile.SpacingM = profile.MatureSpreadM
	}
	return profile
}

// MergedProfiles combines the catalog with the design's custom plants so a
// PlantSelection can reference either by ID.
func MergedProfiles(state DesignState, plants []PlantProfile) map[string]PlantProfile {
	plantByID := make(map[string]PlantProfile, len(plants)+len(state.CustomPlants))
	for _, plant := range plants {
		plantByID[plant.ID] = plant
	}
	for _, custom := range state.CustomPlants {
		plantByID[custom.ID] = custom.Profile()
	}
	return plantByID
}

// normalizeEnum maps legacy free-text habit values ("partial shade",
// "slightly acidic") onto the dashed enum form used by rules.
func normalizeEnum(value string) string {
	return strings.ReplaceAll(strings.TrimSpace(strings.ToLower(value)), " ", "-")
}

func defaultValue(value, fallback string) string {
	if value == "" {
		return fallback
	}
	return value
}

// DesignState is the single document a design edits: plants, custom plants,
// style and — since the layout/design merge — the garden layout itself.
// Layout is a private copy of the template the design started from; when it
// is set the server evaluates, briefs and packs against it and TemplateID is
// only kept as provenance. Designs saved before the merge have no Layout and
// keep resolving TemplateID against the templates table.
type DesignState struct {
	TemplateID   string           `json:"templateId"`
	Layout       *GardenTemplate  `json:"layout,omitempty"`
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

// PlantProfile habit enums:
//
//	Light: full-sun | partial-sun | partial-shade | shade
//	Water: low | dry-medium | medium | moist
//	PH: acidic | slightly-acidic | neutral | alkaline
//	Maintenance: low | medium | high
//	Type: tree | shrub | perennial | grass | bulb | climber | groundcover
//	Form (bloom/foliage silhouette for 3D rendering):
//	  spike | daisy | globe | cup | plume | rosette | fan | mound | dome | blade
//	  empty = generic silhouette derived from Type
//	DisplayColor: characteristic bloom/foliage hex, used as the default
//	selection color so newly added plants look recognizable immediately.
type PlantProfile struct {
	ID             string  `json:"id"`
	CommonName     string  `json:"commonName"`
	Label          string  `json:"label"`
	Type           string  `json:"type"`
	Form           string  `json:"form,omitempty"`
	DisplayColor   string  `json:"displayColor,omitempty"`
	Light          string  `json:"light"`
	Water          string  `json:"water"`
	PH             string  `json:"ph"`
	InterestMonths []int   `json:"interestMonths"`
	Maintenance    string  `json:"maintenance"`
	Evergreen      bool    `json:"evergreen"`
	Custom         bool    `json:"custom,omitempty"`
	Notes          string  `json:"notes"`
	MatureHeightM  float64 `json:"matureHeightM"`
	MatureSpreadM  float64 `json:"matureSpreadM"`
	SpacingM       float64 `json:"spacingM"`
	CostLow        float64 `json:"costLow"`
	CostHigh       float64 `json:"costHigh"`
}

// Shape values of SpatialArea. An empty Shape is treated as a rectangle.
const (
	ShapeRectangle = "rectangle"
	ShapeCircle    = "circle"
	ShapePolygon   = "polygon"
)

// Polygon vertex limits, shared with the frontend editor.
const (
	MinPolygonPoints = 3
	MaxPolygonPoints = 64
)

// SpatialArea is a flat region used by the three template lists
// (PlantableAreas, ExclusionAreas, Surfaces). Rectangles and circles are
// centred on X/Z. Polygons keep X/Z as the anchor and list their vertices in
// Points as offsets from that anchor, so moving an area only rewrites X/Z; the
// frontend re-centres the anchor on the centroid after every vertex edit and
// the backend only validates (spatial.ValidateTemplate).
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
	// Points holds polygon vertices [dx, dz] relative to (X, Z) in metres,
	// 3..64 entries in either winding. Only meaningful when Shape == "polygon".
	Points [][2]float64 `json:"points,omitempty"`
	// Surface is the material of an entry in GardenTemplate.Surfaces:
	// path | paving | gravel | lawn | deck (see SurfaceKinds). Empty for beds
	// and exclusion areas.
	Surface string `json:"surface,omitempty"`
}

// SpatialLocation classifies one ground point: the exclusion area
// (FeatureID), the surface (SurfaceID) and the plantable zone (ZoneID) that
// contain it. The three are independent and each may be empty.
type SpatialLocation struct {
	ZoneID    string `json:"zoneId,omitempty"`
	FeatureID string `json:"featureId,omitempty"`
	SurfaceID string `json:"surfaceId,omitempty"`
}

// SurfaceKind describes a drawable ground material. BlocksPlanting kinds raise
// a hard rule warning when a specimen lands on them (surface_conflict, or
// path_clearance for paths); lawn and gravel stay plantable.
type SurfaceKind struct {
	ID             string
	Label          string
	PromptNoun     string
	BlocksPlanting bool
}

// SurfaceKinds is the closed list of surface materials, in palette order.
var SurfaceKinds = []SurfaceKind{
	{ID: "path", Label: "小径", PromptNoun: "stone garden path", BlocksPlanting: true},
	{ID: "paving", Label: "铺装", PromptNoun: "paved patio", BlocksPlanting: true},
	{ID: "gravel", Label: "砾石", PromptNoun: "gravel area", BlocksPlanting: false},
	{ID: "lawn", Label: "草坪", PromptNoun: "lawn", BlocksPlanting: false},
	{ID: "deck", Label: "木平台", PromptNoun: "wooden deck", BlocksPlanting: true},
}

// SurfaceKindByID looks up a surface material; unknown ids report false.
func SurfaceKindByID(id string) (SurfaceKind, bool) {
	for _, kind := range SurfaceKinds {
		if kind.ID == id {
			return kind, true
		}
	}
	return SurfaceKind{}, false
}

type GardenZone struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Light       string   `json:"light"`
	Water       string   `json:"water"`
	PH          string   `json:"ph"`
	Constraints []string `json:"constraints"`
}

// Terrace is a raised flat ground region (rectangle centred at X/Z). Ground
// height inside the terrace is Elevation metres; outside all terraces it is 0.
// Later terraces in the slice win where terraces overlap.
type Terrace struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	X         float64 `json:"x"`
	Z         float64 `json:"z"`
	Width     float64 `json:"width"`
	Depth     float64 `json:"depth"`
	Elevation float64 `json:"elevation"`
}

// Structure is a parametric hardscape object placed in the garden, editable
// like a plant. Kind enum: retaining-wall | stairs | fence | platform | tree.
// Width runs along local X, Depth along local Z, RotationDeg rotates around Y.
// Stairs rise from the south (+Z) edge to the north (-Z) edge across Steps
// treads, climbing Height metres. Tree uses Width as canopy spread.
type Structure struct {
	ID          string  `json:"id"`
	Kind        string  `json:"kind"`
	Name        string  `json:"name"`
	X           float64 `json:"x"`
	Z           float64 `json:"z"`
	Width       float64 `json:"width"`
	Depth       float64 `json:"depth"`
	Height      float64 `json:"height"`
	RotationDeg float64 `json:"rotationDeg,omitempty"`
	Steps       int     `json:"steps,omitempty"`
	Color       string  `json:"color,omitempty"`
}

type GardenTemplate struct {
	ID             string        `json:"id"`
	Name           string        `json:"name"`
	Description    string        `json:"description"`
	WidthM         float64       `json:"widthM"`
	DepthM         float64       `json:"depthM"`
	Builtin        bool          `json:"builtin"`
	Zones          []GardenZone  `json:"zones"`
	PlantableAreas []SpatialArea `json:"plantableAreas"`
	ExclusionAreas []SpatialArea `json:"exclusionAreas"`
	// Surfaces are visible ground materials (paths, paving, gravel, lawn,
	// decks); each entry's Surface names its SurfaceKind.
	Surfaces   []SpatialArea `json:"surfaces,omitempty"`
	Terraces   []Terrace     `json:"terraces,omitempty"`
	Structures []Structure   `json:"structures,omitempty"`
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
			{PlantID: "grass", ZoneID: "lower-lawn-edge", X: -0.05, Z: 3.2, Count: 10, Color: "#8fa35c", Enabled: true, Specimens: []PlantSpecimen{{ID: "grass-1", X: -5, Z: 3.2}, {ID: "grass-2", X: -3.9, Z: 3.2}, {ID: "grass-3", X: -2.8, Z: 3.2}, {ID: "grass-4", X: -1.7, Z: 3.2}, {ID: "grass-5", X: -0.6, Z: 3.2}, {ID: "grass-6", X: 0.5, Z: 3.2}, {ID: "grass-7", X: 1.6, Z: 3.2}, {ID: "grass-8", X: 2.7, Z: 3.2}, {ID: "grass-9", X: 3.8, Z: 3.2}, {ID: "grass-10", X: 4.9, Z: 3.2}}},
		},
		CustomPlants: []CustomPlant{
			// 幼年鸡爪槭：冠幅按当前株型而非极限成年冠幅，避免示例设计自带重叠警告
			{ID: "custom-maple", Name: "鸡爪槭", Type: "tree", ZoneID: "plum-shade", Count: 1, Color: "#b34f5c", Light: "partial-shade", Water: "medium", PH: "slightly-acidic", Maintenance: "low", MatureHeightM: 2.2, MatureSpreadM: 0.9, SpacingM: 0.9, InterestMonths: []int{4, 5, 6, 9, 10, 11}},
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
