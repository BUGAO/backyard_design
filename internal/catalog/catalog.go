package catalog

import "backyard-design/internal/domain"

func DefaultDesignState() domain.DesignState {
	return domain.DefaultDesignState()
}

func DefaultGardenTemplate() domain.GardenTemplate {
	return domain.GardenTemplate{
		ID:   "south-backyard-v1",
		Name: "South-facing backyard with plum tree and retaining wall",
		Description: "Fixed MVP backyard template with cedar fence, gray block retaining wall, central stairs, mature plum tree, upper terrace planting bed, and lower lawn.",
		Zones: []domain.GardenZone{
			{ID: "sunny-side-beds", Name: "Sunny side beds", Light: "full-sun", Water: "medium", PH: "neutral", Constraints: []string{"keep mature plant spread out of stair path"}},
			{ID: "plum-shade", Name: "Plum tree partial shade", Light: "partial-shade", Water: "moist", PH: "slightly-acidic", Constraints: []string{"avoid deep digging in plum tree root zone"}},
			{ID: "retaining-wall-edge", Name: "Retaining wall edge", Light: "full-sun", Water: "dry-medium", PH: "neutral", Constraints: []string{"use lower plants to preserve wall and stair visibility"}},
			{ID: "fence-evergreen", Name: "Fence and background evergreen zone", Light: "partial-sun", Water: "medium", PH: "slightly-acidic", Constraints: []string{"preserve winter structure and fence access"}},
			{ID: "stair-clearance", Name: "Central stair and landing clearance", Light: "full-sun", Water: "dry-medium", PH: "neutral", Constraints: []string{"no shrubs or trees should block circulation"}},
			{ID: "lower-lawn-edge", Name: "Lower lawn edge", Light: "full-sun", Water: "dry-medium", PH: "neutral", Constraints: []string{"use durable edging plants and grasses"}},
		},
	}
}

func DefaultPlants() []domain.PlantProfile {
	return []domain.PlantProfile{
		{ID: "hydrangea", CommonName: "Hydrangea", Label: "Hydrangea macrophylla / paniculata", Light: "partial-shade", Water: "moist", PH: "slightly-acidic", HeightClass: "medium", SpreadClass: "medium", InterestMonths: []int{6, 7, 8, 9, 10, 11, 12}, Maintenance: "medium", SuitableZones: []string{"plum-shade", "fence-evergreen"}, Notes: "Best under dappled plum shade with stable moisture and mulch."},
		{ID: "rose", CommonName: "Shrub rose", Label: "Landscape shrub rose", Light: "full-sun", Water: "medium", PH: "neutral", HeightClass: "medium", SpreadClass: "medium", InterestMonths: []int{5, 6, 7, 8, 9, 10}, Maintenance: "high", SuitableZones: []string{"sunny-side-beds", "retaining-wall-edge"}, Notes: "Use in the sunny left and right beds with airflow and drip irrigation."},
		{ID: "peony", CommonName: "Peony", Label: "Paeonia lactiflora", Light: "full-sun", Water: "medium", PH: "neutral", HeightClass: "medium", SpreadClass: "medium", InterestMonths: []int{4, 5, 6}, Maintenance: "medium", SuitableZones: []string{"sunny-side-beds"}, Notes: "Plant shallowly in sunny, well-drained soil between roses."},
		{ID: "evergreen", CommonName: "Evergreen structure shrub", Label: "Kalmia, dwarf rhododendron, boxwood, holly", Light: "partial-sun", Water: "medium", PH: "slightly-acidic", HeightClass: "tall", SpreadClass: "medium", InterestMonths: []int{1, 2, 3, 4, 5, 10, 11, 12}, Maintenance: "low", SuitableZones: []string{"fence-evergreen", "plum-shade"}, Notes: "Forms winter structure and a calm background against the cedar fence."},
		{ID: "perennial", CommonName: "Catmint, salvia, lavender mix", Label: "Sun perennial matrix", Light: "full-sun", Water: "dry-medium", PH: "neutral", HeightClass: "low", SpreadClass: "small", InterestMonths: []int{5, 6, 7, 8, 9, 10}, Maintenance: "low", SuitableZones: []string{"sunny-side-beds", "retaining-wall-edge", "lower-lawn-edge"}, Notes: "Softens wall edges and supports pollinators."},
		{ID: "grass", CommonName: "Ornamental grass", Label: "Pennisetum / Deschampsia / Sesleria", Light: "full-sun", Water: "dry-medium", PH: "neutral", HeightClass: "low", SpreadClass: "small", InterestMonths: []int{7, 8, 9, 10, 11, 12, 1, 2}, Maintenance: "low", SuitableZones: []string{"retaining-wall-edge", "lower-lawn-edge", "sunny-side-beds"}, Notes: "Adds autumn and winter movement without heavy maintenance."},
	}
}
