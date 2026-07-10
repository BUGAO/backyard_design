export function createDefaultState() {
  return {
    templateId: "south-backyard-v1",
    plants: [
      { plantId: "hydrangea", zoneId: "plum-shade", x: -0.7, z: -1.65, count: 3, color: "#e8b9c8", enabled: true, specimens: [{ id: "hydrangea-1", x: -1.3, z: -1.15 }, { id: "hydrangea-2", x: -1.5, z: -2.6 }, { id: "hydrangea-3", x: 0.7, z: -1.2 }] },
      { plantId: "rose", zoneId: "sunny-side-beds", x: -4.28, z: -0.7, count: 4, color: "#d96f85", enabled: true, specimens: [{ id: "rose-1", x: -5, z: -1.3 }, { id: "rose-2", x: -3.55, z: -1.3 }, { id: "rose-3", x: -5, z: -0.1 }, { id: "rose-4", x: -3.55, z: -0.1 }] },
      { plantId: "peony", zoneId: "sunny-side-beds", x: 3.2, z: -0.55, count: 6, color: "#f0d7d2", enabled: true, specimens: [{ id: "peony-1", x: 2, z: -1.05 }, { id: "peony-2", x: 3.2, z: -1.05 }, { id: "peony-3", x: 4.4, z: -1.05 }, { id: "peony-4", x: 2, z: -0.05 }, { id: "peony-5", x: 3.2, z: -0.05 }, { id: "peony-6", x: 4.4, z: -0.05 }] },
      { plantId: "evergreen", zoneId: "fence-evergreen", x: -0.17, z: -3.5, count: 8, color: "#31543a", enabled: true, specimens: [{ id: "evergreen-1", x: -5.4, z: -3.5 }, { id: "evergreen-2", x: -4, z: -3.5 }, { id: "evergreen-3", x: -2.5, z: -3.5 }, { id: "evergreen-4", x: 0, z: -3.5 }, { id: "evergreen-5", x: 1.5, z: -3.5 }, { id: "evergreen-6", x: 3, z: -3.5 }, { id: "evergreen-7", x: 4.3, z: -3.5 }, { id: "evergreen-8", x: 5.6, z: -3.5 }] },
      { plantId: "perennial", zoneId: "retaining-wall-edge", x: 0, z: 1.15, count: 18, color: "#8f7bb7", enabled: true, specimens: [{ id: "perennial-1", x: -5.4, z: 1.15 }, { id: "perennial-2", x: -4.85, z: 1.15 }, { id: "perennial-3", x: -4.3, z: 1.15 }, { id: "perennial-4", x: -3.75, z: 1.15 }, { id: "perennial-5", x: -3.2, z: 1.15 }, { id: "perennial-6", x: -2.65, z: 1.15 }, { id: "perennial-7", x: -2.1, z: 1.15 }, { id: "perennial-8", x: -1.55, z: 1.15 }, { id: "perennial-9", x: -1, z: 1.15 }, { id: "perennial-10", x: 1, z: 1.15 }, { id: "perennial-11", x: 1.55, z: 1.15 }, { id: "perennial-12", x: 2.1, z: 1.15 }, { id: "perennial-13", x: 2.65, z: 1.15 }, { id: "perennial-14", x: 3.2, z: 1.15 }, { id: "perennial-15", x: 3.75, z: 1.15 }, { id: "perennial-16", x: 4.3, z: 1.15 }, { id: "perennial-17", x: 4.85, z: 1.15 }, { id: "perennial-18", x: 5.4, z: 1.15 }] },
      { plantId: "grass", zoneId: "lower-lawn-edge", x: -0.05, z: 3.2, count: 10, color: "#c5a36b", enabled: true, specimens: [{ id: "grass-1", x: -5, z: 3.2 }, { id: "grass-2", x: -3.9, z: 3.2 }, { id: "grass-3", x: -2.8, z: 3.2 }, { id: "grass-4", x: -1.7, z: 3.2 }, { id: "grass-5", x: -0.6, z: 3.2 }, { id: "grass-6", x: 0.5, z: 3.2 }, { id: "grass-7", x: 1.6, z: 3.2 }, { id: "grass-8", x: 2.7, z: 3.2 }, { id: "grass-9", x: 3.8, z: 3.2 }, { id: "grass-10", x: 4.9, z: 3.2 }] }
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
