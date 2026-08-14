import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { VersionReview } from "./VersionReview.jsx";

const version = {
  id: "version_1",
  name: "版本 1",
  prompt: "initial garden prompt",
  evaluation: { overallScore: 88, hardWarnings: [] },
  snapshot: { plants: [{ plantId: "rose", count: 8 }] }
};

function createApi(overrides = {}) {
  return {
    getImageProviders: vi.fn().mockResolvedValue([
      { id: "gemini", name: "Google Gemini 图像", available: true },
      { id: "openai", name: "OpenAI gpt-image-2", available: false },
      { id: "mock", name: "本地占位图（无 API 费用）", available: true }
    ]),
    getVersionBrief: vi.fn().mockResolvedValue({ site: { name: "南向后院" }, placements: [{ name: "灌木月季" }] }),
    listImageValidations: vi.fn().mockResolvedValue([]),
    createImageValidation: vi.fn().mockResolvedValue({ id: "validation_1", imageUrl: "https://example.test/garden.png", verdict: "matches", tags: ["layout"], note: "good" }),
    updateVersionPrompt: vi.fn().mockResolvedValue({ ...version, prompt: "refined garden prompt" }),
    renderVersionImage: vi.fn().mockResolvedValue({ id: "validation_2", provider: "gemini", status: "generated", imageUrl: "/uploads/render_1.png", verdict: "reference-only", note: "由 gemini-3.1-flash-image 自动生成" }),
    uploadImage: vi.fn().mockResolvedValue({ url: "/uploads/upload_1.png" }),
    ...overrides
  };
}

describe("VersionReview", () => {
  test("复制 brief 并保存人工评审记录", async () => {
    const api = createApi();
    render(<VersionReview api={api} version={version} onVersionUpdate={() => {}} onStatus={() => {}} />);

    expect(await screen.findByRole("button", { name: /复制设计 brief/ })).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("图像 prompt"));
    await userEvent.type(screen.getByLabelText("图像 prompt"), "refined garden prompt");
    await userEvent.click(screen.getByRole("button", { name: /保存 prompt/ }));
    await userEvent.type(screen.getByLabelText("验证图片 URL"), "https://example.test/garden.png");
    await userEvent.click(screen.getByRole("button", { name: "符合设计" }));
    await userEvent.click(screen.getByRole("button", { name: "布局标签" }));
    await userEvent.click(screen.getByRole("button", { name: /保存评审记录/ }));

    await waitFor(() => expect(api.createImageValidation).toHaveBeenCalledWith("version_1", expect.objectContaining({ verdict: "matches", tags: ["layout"] })));
    expect(await screen.findByText("符合设计", { selector: "strong" })).toBeInTheDocument();
  });

  test("通过可用的图像服务生成效果图并加入画廊", async () => {
    const api = createApi();
    const onStatus = vi.fn();
    render(<VersionReview api={api} version={version} onVersionUpdate={() => {}} onStatus={onStatus} captureRef={{ current: () => "data:image/png;base64,QUJD" }} />);

    const select = await screen.findByLabelText("选择图像服务");
    expect(select).toHaveValue("gemini");
    // 未配置 key 的服务不出现在下拉里
    expect(screen.queryByRole("option", { name: "OpenAI gpt-image-2" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "生成效果图" }));

    await waitFor(() => expect(api.renderVersionImage).toHaveBeenCalledWith("version_1", expect.objectContaining({
      provider: "gemini",
      baseImage: "data:image/png;base64,QUJD"
    })));
    expect(await screen.findByAltText("花园效果图")).toBeInTheDocument();
  });

  test("本地上传图片后回填验证 URL", async () => {
    const api = createApi();
    render(<VersionReview api={api} version={version} onVersionUpdate={() => {}} onStatus={() => {}} />);

    const fileInput = await screen.findByLabelText("本地上传验证图片");
    await userEvent.upload(fileInput, new File(["fake"], "garden.png", { type: "image/png" }));

    await waitFor(() => expect(api.uploadImage).toHaveBeenCalled());
    expect(screen.getByLabelText("验证图片 URL")).toHaveValue("/uploads/upload_1.png");
  });
});
