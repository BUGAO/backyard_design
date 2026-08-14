import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { PlantingPack } from "./PlantingPack.jsx";

describe("PlantingPack", () => {
  test("展示咨询警告、间距与人民币成本", async () => {
    const api = { getPlantingPack: vi.fn().mockResolvedValue({ advisory: true, warnings: ["灌木月季 阻挡了「中央台阶与平台」的通行净空。"], totalCostLow: 220, totalCostHigh: 380, items: [{ plantId: "rose", name: "灌木月季", count: 8, zoneId: "sunny-side-beds", recommendedSpacingM: 1, actualSpacingM: 0.8, costLow: 200, costHigh: 336, installationNote: "保持通风。" }] }) };
    render(<PlantingPack api={api} versionId="version_1" />);

    expect(await screen.findByText(/阻挡了「中央台阶与平台」/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "种植清单" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /灌木月季/ })).toBeInTheDocument();
    expect(screen.getByText(/¥220/)).toBeInTheDocument();
  });
});
