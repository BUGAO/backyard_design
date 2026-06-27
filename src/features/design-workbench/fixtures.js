export function createDefaultState() {
  return {
    templateId: "south-backyard-v1",
    plants: [
      { plantId: "hydrangea", zoneId: "plum-shade", count: 7, color: "#e8b9c8", enabled: true },
      { plantId: "rose", zoneId: "sunny-side-beds", count: 8, color: "#d96f85", enabled: true },
      { plantId: "peony", zoneId: "sunny-side-beds", count: 6, color: "#f0d7d2", enabled: true },
      { plantId: "evergreen", zoneId: "fence-evergreen", count: 8, color: "#31543a", enabled: true },
      { plantId: "perennial", zoneId: "retaining-wall-edge", count: 24, color: "#8f7bb7", enabled: true },
      { plantId: "grass", zoneId: "lower-lawn-edge", count: 10, color: "#c5a36b", enabled: true }
    ],
    customPlants: [
      {
        id: "custom-maple",
        name: "Japanese maple",
        type: "small tree",
        zoneId: "plum-shade",
        count: 1,
        color: "#b34f5c",
        light: "partial shade",
        water: "medium",
        ph: "slightly acidic"
      }
    ],
    style: {
      mood: "warm, cozy, four-season cottage garden",
      palette: "soft pink, blush, cream, lavender-purple, layered greens, warm cedar, gray stone",
      maintenance: "moderate DIY maintenance",
      imageView: "wide straight-on front view from the lower lawn toward the retaining wall and upper planting terrace",
      hardscapeNote: "keep central stairs open; add tidy gravel and large-stone landing near the stairs"
    }
  };
}
