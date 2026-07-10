import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { VersionReview } from "./VersionReview.jsx";

const version = {
  id: "version_1",
  name: "Balanced version",
  prompt: "initial garden prompt",
  evaluation: { overallScore: 88, hardWarnings: [] },
  snapshot: { plants: [{ plantId: "rose", count: 8 }] }
};

describe("VersionReview", () => {
  test("copies the structured brief and saves a reviewed manual validation", async () => {
    const api = {
      getVersionBrief: vi.fn().mockResolvedValue({ site: { name: "South-facing backyard" }, placements: [{ name: "Shrub rose" }] }),
      listImageValidations: vi.fn().mockResolvedValue([]),
      createImageValidation: vi.fn().mockResolvedValue({ id: "validation_1", imageUrl: "https://example.test/garden.png", verdict: "matches", tags: ["layout"], note: "good" }),
      updateVersionPrompt: vi.fn().mockResolvedValue({ ...version, prompt: "refined garden prompt" })
    };
    render(<VersionReview api={api} version={version} onVersionUpdate={() => {}} onStatus={() => {}} />);

    expect(await screen.findByRole("button", { name: /Copy design brief/i })).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText(/Refined image prompt/i));
    await userEvent.type(screen.getByLabelText(/Refined image prompt/i), "refined garden prompt");
    await userEvent.click(screen.getByRole("button", { name: /Save refined prompt/i }));
    await userEvent.type(screen.getByLabelText(/Validation image URL/i), "https://example.test/garden.png");
    await userEvent.click(screen.getByRole("button", { name: /Matches design/i }));
    await userEvent.click(screen.getByRole("button", { name: /Layout tag/i }));
    await userEvent.click(screen.getByRole("button", { name: /Attach reviewed image/i }));

    await waitFor(() => expect(api.createImageValidation).toHaveBeenCalledWith("version_1", expect.objectContaining({ verdict: "matches", tags: ["layout"] })));
    expect(await screen.findByText("matches", { selector: "strong" })).toBeInTheDocument();
  });
});
