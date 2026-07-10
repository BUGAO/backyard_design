import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { PlantingPack } from "./PlantingPack.jsx";

describe("PlantingPack", () => {
  test("renders advisory warning, spacing, and cost for a saved version", async () => {
    const api = { getPlantingPack: vi.fn().mockResolvedValue({ advisory: true, warnings: ["Rose blocks the stairs"], totalCostLow: 220, totalCostHigh: 380, items: [{ plantId: "rose", name: "Shrub rose", count: 8, zoneId: "sunny-side-beds", recommendedSpacingM: 1, actualSpacingM: .8, costLow: 200, costHigh: 336, installationNote: "Maintain airflow." }] }) };
    render(<PlantingPack api={api} versionId="version_1" />);

    expect(await screen.findByText(/Rose blocks the stairs/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Planting pack/i })).toBeInTheDocument();
    expect(screen.getByText(/Shrub rose/i)).toBeInTheDocument();
    expect(screen.getByText(/\$220/)).toBeInTheDocument();
  });
});
