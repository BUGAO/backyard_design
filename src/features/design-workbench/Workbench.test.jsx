import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { Workbench } from "./Workbench.jsx";
import { createDefaultState } from "./fixtures.js";

function createApi(overrides = {}) {
  const state = createDefaultState();
  const evaluation = {
    overallScore: 88,
    categoryScores: {
      lightFit: 92,
      waterFit: 85,
      seasonalInterest: 90,
      maintenance: 82,
      structureLayering: 91
    },
    hardWarnings: [],
    softSuggestions: [{ code: "maintenance_load", severity: "soft", message: "Roses add maintenance; keep airflow open." }],
    summary: "The design is broadly garden-ready."
  };
  return {
    getTemplate: vi.fn().mockResolvedValue({
      id: "south-backyard-v1",
      name: "South-facing backyard",
      zones: [{ id: "plum-shade", name: "Plum tree partial shade" }]
    }),
    getPlants: vi.fn().mockResolvedValue([
      { id: "hydrangea", commonName: "Hydrangea", label: "Hydrangea", suitableZones: ["plum-shade"], interestMonths: [6, 7, 8], maintenance: "medium" },
      { id: "rose", commonName: "Shrub rose", label: "Landscape rose", suitableZones: ["sunny-side-beds"], interestMonths: [5, 6, 7, 8, 9], maintenance: "high" }
    ]),
    listDesigns: vi.fn().mockResolvedValue([]),
    createDesign: vi.fn().mockResolvedValue({ id: "design_1", name: "Backyard concept", state }),
    updateDesign: vi.fn().mockResolvedValue({ id: "design_1", name: "Backyard concept", state }),
    evaluateDesign: vi.fn().mockResolvedValue(evaluation),
	    evaluateState: vi.fn().mockResolvedValue(evaluation),
    listVersions: vi.fn().mockResolvedValue([]),
    createVersion: vi.fn().mockResolvedValue({
      id: "version_1",
      name: "Balanced version",
      prompt: "front-facing backyard landscape concept rendering",
      evaluation,
      snapshot: state,
      notes: "first pass"
    }),
    getPrompt: vi.fn().mockResolvedValue({ prompt: "front-facing backyard landscape concept rendering" }),
	    getVersionBrief: vi.fn().mockResolvedValue({ site: { name: "South-facing backyard" }, placements: [] }),
	    listImageValidations: vi.fn().mockResolvedValue([]),
	    updateVersionPrompt: vi.fn().mockResolvedValue({ id: "version_1", prompt: "refined prompt" }),
	    getPlantingPack: vi.fn().mockResolvedValue({ advisory: false, warnings: [], totalCostLow: 100, totalCostHigh: 200, items: [] }),
    createImageValidation: vi.fn().mockResolvedValue({ id: "image_1", provider: "manual-url", status: "saved", imageUrl: "https://example.com/garden.png" }),
    ...overrides
  };
}

describe("Workbench", () => {
  test("loads the fixed backyard, plant editor, and rule score", async () => {
    render(<Workbench api={createApi()} />);

    expect(await screen.findByRole("heading", { name: /Garden Design Workbench/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Interactive 3D garden scene/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Front view/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Top view/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reset camera/i })).toBeInTheDocument();
    expect(screen.getAllByText("Hydrangea").length).toBeGreaterThan(0);
    expect(screen.getByText(/Rule score/i)).toHaveTextContent("88");
    expect(screen.getByText(/Roses add maintenance/i)).toBeInTheDocument();
  });

  test("updates the interactive 3D scene signature when plant colors change", async () => {
    render(<Workbench api={createApi()} />);

    const scene = await screen.findByLabelText(/Interactive 3D garden scene/i);
    expect(scene).toHaveAttribute("data-scene-signature", expect.stringContaining("rose:#d96f85"));

    fireEvent.change(screen.getByLabelText(/Shrub rose color/i), { target: { value: "#ff6699" } });

    expect(scene).toHaveAttribute("data-scene-signature", expect.stringContaining("rose:#ff6699"));
  });

  test("moves a selected plant group in the 3D scene and saves placement coordinates", async () => {
    const api = createApi();
    render(<Workbench api={api} />);

    const scene = await screen.findByLabelText(/Interactive 3D garden scene/i);
    expect(scene).toHaveAttribute("data-scene-signature", expect.stringContaining("rose:-4.28:-0.7"));
    expect(scene).toHaveAttribute("data-edit-mode", "false");
    expect(screen.queryByRole("button", { name: /Move selected east/i })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Edit planting positions/i }));
    expect(scene).toHaveAttribute("data-edit-mode", "true");
    await userEvent.click(screen.getByRole("button", { name: /Select Shrub rose/i }));
    await userEvent.click(screen.getByRole("button", { name: /Move selected east/i }));
    await userEvent.click(screen.getByRole("button", { name: /Move selected north/i }));
    await userEvent.click(screen.getByRole("button", { name: /Save design/i }));

    await waitFor(() => expect(api.updateDesign).toHaveBeenCalled());
    const payload = api.updateDesign.mock.calls.at(-1)[1];
    const rose = payload.state.plants.find((plant) => plant.plantId === "rose");
    expect(rose.x).toBeGreaterThan(-4.28);
    expect(rose.z).toBeLessThan(-0.7);
  });

  test("moves a single plant within the selected cluster and saves specimen coordinates", async () => {
    const api = createApi();
    render(<Workbench api={api} />);

    await screen.findByLabelText(/Interactive 3D garden scene/i);
    await userEvent.click(screen.getByRole("button", { name: /Edit planting positions/i }));
    await userEvent.click(screen.getByRole("button", { name: /Select Shrub rose/i }));
    await userEvent.click(screen.getByRole("button", { name: /Single plant mode/i }));
    await userEvent.click(screen.getByRole("button", { name: /Select Shrub rose plant 1/i }));
    await userEvent.click(screen.getByRole("button", { name: /Move selected plant east/i }));
    await userEvent.click(screen.getByRole("button", { name: /Move selected plant north/i }));
    await userEvent.click(screen.getByRole("button", { name: /Save design/i }));

    await waitFor(() => expect(api.updateDesign).toHaveBeenCalled());
    const payload = api.updateDesign.mock.calls.at(-1)[1];
    const rose = payload.state.plants.find((plant) => plant.plantId === "rose");
    expect(rose.x).toBe(-4.28);
    expect(rose.z).toBe(-0.7);
    expect(rose.specimens[0].x).toBeGreaterThan(-5);
    expect(rose.specimens[0].z).toBeLessThan(-1.3);
  });

  test("edits a plant count and saves the current design through the API", async () => {
    const api = createApi();
    render(<Workbench api={api} />);

    const slider = await screen.findByLabelText(/Hydrangea count/i);
    await userEvent.clear(slider);
    await userEvent.type(slider, "9");
    await userEvent.click(screen.getByRole("button", { name: /Save design/i }));

    await waitFor(() => expect(api.updateDesign).toHaveBeenCalled());
    const payload = api.updateDesign.mock.calls.at(-1)[1];
    expect(payload.state.plants.find((plant) => plant.plantId === "hydrangea").count).toBe(9);
  });

  test("creates a version, displays its prompt, and records manual image validation", async () => {
    const api = createApi();
    render(<Workbench api={api} />);

    await screen.findByRole("heading", { name: /Garden Design Workbench/i });
    await userEvent.type(screen.getByLabelText(/Version notes/i), "first pass");
    await userEvent.click(screen.getByRole("button", { name: /Save version/i }));

    expect(await screen.findByText("Balanced version")).toBeInTheDocument();
    expect(screen.getByDisplayValue(/front-facing backyard landscape/i)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/Validation image URL/i), "https://example.com/garden.png");
    await userEvent.click(screen.getByRole("button", { name: /Attach reviewed image/i }));

    await waitFor(() => expect(api.createImageValidation).toHaveBeenCalledWith("version_1", {
      provider: "manual-url",
      status: "saved",
      imageUrl: "https://example.com/garden.png",
      note: "",
      verdict: "reference-only",
      tags: []
    }));
  });

  test("evaluates a moved plant immediately and exposes its spatial warning", async () => {
    const api = createApi({
      evaluateState: vi.fn().mockResolvedValue({
        overallScore: 61,
        categoryScores: { lightFit: 100, waterFit: 100, soilFit: 100, seasonalInterest: 88, maintenance: 82, structureLayering: 42 },
        hardWarnings: [{ code: "path_clearance", severity: "hard", message: "Shrub rose blocks the central stair and landing clearance.", relatedPlantIds: ["rose"] }],
        softSuggestions: [],
        summary: "Move the rose out of the stairs."
      })
    });
    render(<Workbench api={api} />);

    await screen.findByLabelText(/Interactive 3D garden scene/i);
    await userEvent.click(screen.getByRole("button", { name: /Edit planting positions/i }));
    await userEvent.click(screen.getByRole("button", { name: /Select Shrub rose/i }));
    await userEvent.click(screen.getByRole("button", { name: /Move selected east/i }));

    expect(await screen.findByRole("button", { name: /Shrub rose blocks the central stair/i })).toBeInTheDocument();
    expect(api.evaluateState).toHaveBeenCalled();
  });

  test("removes a plant from the plan and adds it back from the palette", async () => {
    render(<Workbench api={createApi()} />);

    await screen.findByLabelText(/Interactive 3D garden scene/i);
    await userEvent.click(screen.getByRole("button", { name: /Remove Shrub rose/i }));
    expect(screen.getByRole("button", { name: /Add Shrub rose/i })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Add Shrub rose/i }));
    expect(screen.getByLabelText(/Shrub rose count/i)).toBeInTheDocument();
  });
});
