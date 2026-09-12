import { act, createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { Workbench } from "./Workbench.jsx";
import { createBuiltinTemplate, createDefaultState } from "./fixtures.js";
import { interactionStore, resetInteraction } from "./interaction/interactionStore.js";
import { PALETTE_MIME, encodePalettePayload } from "./interaction/paletteDrag.js";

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
    softSuggestions: [{ code: "maintenance_load", severity: "soft", message: "月季会增加维护负担，注意通风。" }],
    summary: "设计基本达到可落地状态。"
  };
  return {
    listTemplates: vi.fn().mockResolvedValue([createBuiltinTemplate()]),
    getPlants: vi.fn().mockResolvedValue([
      { id: "hydrangea", commonName: "绣球", label: "Hydrangea", type: "shrub", light: "partial-shade", water: "moist", ph: "slightly-acidic", maintenance: "medium", spacingM: 1.25, costLow: 45, costHigh: 90 },
      { id: "rose", commonName: "灌木月季", label: "Rosa hybrids", type: "shrub", light: "full-sun", water: "medium", ph: "neutral", maintenance: "high", spacingM: 1, costLow: 25, costHigh: 60 }
    ]),
    getImageProviders: vi.fn().mockResolvedValue([{ id: "mock", name: "本地占位图（无 API 费用）", available: true }]),
    listDesigns: vi.fn().mockResolvedValue([]),
    createDesign: vi.fn().mockResolvedValue({ id: "design_1", name: "我的后院设计", state }),
    updateDesign: vi.fn().mockResolvedValue({ id: "design_1", name: "我的后院设计", state }),
    deleteDesign: vi.fn().mockResolvedValue({ status: "deleted" }),
    createTemplate: vi.fn().mockImplementation(async (payload) => ({ ...payload, id: "tpl_custom_1", builtin: false })),
    updateTemplate: vi.fn().mockImplementation(async (id, payload) => ({ ...payload, id })),
    evaluateDesign: vi.fn().mockResolvedValue(evaluation),
    evaluateState: vi.fn().mockResolvedValue(evaluation),
    listVersions: vi.fn().mockResolvedValue([]),
    createVersion: vi.fn().mockResolvedValue({
      id: "version_1",
      name: "版本 1",
      prompt: "front-facing backyard landscape concept rendering",
      evaluation,
      snapshot: state,
      notes: "first pass"
    }),
    getPrompt: vi.fn().mockResolvedValue({ prompt: "front-facing backyard landscape concept rendering" }),
    getVersionBrief: vi.fn().mockResolvedValue({ site: { name: "南向后院" }, placements: [] }),
    listImageValidations: vi.fn().mockResolvedValue([]),
    updateVersionPrompt: vi.fn().mockResolvedValue({ id: "version_1", prompt: "refined prompt" }),
    getPlantingPack: vi.fn().mockResolvedValue({ advisory: false, warnings: [], totalCostLow: 100, totalCostHigh: 200, items: [] }),
    createImageValidation: vi.fn().mockResolvedValue({ id: "image_1", provider: "manual-url", status: "saved", imageUrl: "https://example.com/garden.png" }),
    renderVersionImage: vi.fn().mockResolvedValue({ id: "image_2", provider: "mock", status: "generated", imageUrl: "/uploads/render.png" }),
    uploadImage: vi.fn().mockResolvedValue({ url: "/uploads/upload.png" }),
    ...overrides
  };
}

describe("Workbench", () => {
  test("加载满屏画布工作台：场景、植物面板与规则评分", async () => {
    render(<Workbench api={createApi()} />);

    expect(await screen.findByRole("heading", { name: "花境设计工作台" })).toBeInTheDocument();
    expect(screen.getByLabelText("交互式 3D 花园场景")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "正面视角" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "俯视视角" })).toBeInTheDocument();
    expect(screen.getAllByText("绣球").length).toBeGreaterThan(0);
    expect(screen.getByText(/规则评分/)).toHaveTextContent("88");
    expect(screen.getByText(/月季会增加维护负担/)).toBeInTheDocument();
  });

  test("修改植物颜色时更新 3D 场景签名", async () => {
    render(<Workbench api={createApi()} />);

    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    expect(scene).toHaveAttribute("data-scene-signature", expect.stringContaining("rose:#d96f85"));

    fireEvent.change(screen.getByLabelText("灌木月季颜色"), { target: { value: "#ff6699" } });

    expect(scene).toHaveAttribute("data-scene-signature", expect.stringContaining("rose:#ff6699"));
  });

  test("选中植物后整组移动并保存坐标（无需编辑模式）", async () => {
    const api = createApi();
    render(<Workbench api={api} />);

    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    expect(scene).toHaveAttribute("data-scene-signature", expect.stringContaining("rose:-4.28:-0.7"));
    expect(screen.queryByRole("button", { name: "整组向东移动" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    await userEvent.click(screen.getByRole("button", { name: "整组向东移动" }));
    await userEvent.click(screen.getByRole("button", { name: "整组向北移动" }));
    await userEvent.click(screen.getByRole("button", { name: /保存设计/ }));

    await waitFor(() => expect(api.updateDesign).toHaveBeenCalled());
    const payload = api.updateDesign.mock.calls.at(-1)[1];
    const rose = payload.state.plants.find((plant) => plant.plantId === "rose");
    expect(rose.x).toBeGreaterThan(-4.28);
    expect(rose.z).toBeLessThan(-0.7);
  });

  test("单株移动并保存单株坐标", async () => {
    const api = createApi();
    render(<Workbench api={api} />);

    await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季第1株" }));
    await userEvent.click(screen.getByRole("button", { name: "单株向东移动" }));
    await userEvent.click(screen.getByRole("button", { name: "单株向北移动" }));
    await userEvent.click(screen.getByRole("button", { name: /保存设计/ }));

    await waitFor(() => expect(api.updateDesign).toHaveBeenCalled());
    const payload = api.updateDesign.mock.calls.at(-1)[1];
    const rose = payload.state.plants.find((plant) => plant.plantId === "rose");
    expect(rose.x).toBe(-4.28);
    expect(rose.z).toBe(-0.7);
    expect(rose.specimens[0].x).toBeGreaterThan(-5);
    expect(rose.specimens[0].z).toBeLessThan(-1.3);
  });

  test("修改植物数量后通过 API 保存设计", async () => {
    const api = createApi();
    render(<Workbench api={api} />);

    const countInput = await screen.findByLabelText("绣球数量");
    await userEvent.clear(countInput);
    await userEvent.type(countInput, "9");
    await userEvent.click(screen.getByRole("button", { name: /保存设计/ }));

    await waitFor(() => expect(api.updateDesign).toHaveBeenCalled());
    const payload = api.updateDesign.mock.calls.at(-1)[1];
    expect(payload.state.plants.find((plant) => plant.plantId === "hydrangea").count).toBe(9);
  });

  test("保存版本、展示 prompt 并记录人工验证", async () => {
    const api = createApi();
    render(<Workbench api={api} />);

    await screen.findByRole("heading", { name: "花境设计工作台" });
    await userEvent.click(screen.getByRole("button", { name: "版本" }));
    await userEvent.type(screen.getByLabelText("版本备注"), "first pass");
    await userEvent.click(screen.getByRole("button", { name: /保存版本/ }));
    expect(await screen.findByText("版本 1")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "效果图" }));
    expect(await screen.findByDisplayValue(/front-facing backyard landscape/i)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("验证图片 URL"), "https://example.com/garden.png");
    await userEvent.click(screen.getByRole("button", { name: /保存评审记录/ }));

    await waitFor(() => expect(api.createImageValidation).toHaveBeenCalledWith("version_1", {
      provider: "manual-url",
      status: "saved",
      imageUrl: "https://example.com/garden.png",
      note: "",
      verdict: "reference-only",
      tags: []
    }));
  });

  test("移动植物后立即评估并展示空间警告", async () => {
    const api = createApi({
      evaluateState: vi.fn().mockResolvedValue({
        overallScore: 61,
        categoryScores: { lightFit: 100, waterFit: 100, soilFit: 100, seasonalInterest: 88, maintenance: 82, structureLayering: 42 },
        hardWarnings: [{ code: "path_clearance", severity: "hard", message: "灌木月季 阻挡了「中央台阶与平台」的通行净空。", relatedPlantIds: ["rose"], relatedSpecimenIds: ["rose-1"] }],
        softSuggestions: [],
        summary: "请把月季移出台阶。"
      })
    });
    render(<Workbench api={api} />);

    await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    await userEvent.click(screen.getByRole("button", { name: "整组向东移动" }));

    expect(await screen.findByRole("button", { name: /阻挡了「中央台阶与平台」/ })).toBeInTheDocument();
    expect(api.evaluateState).toHaveBeenCalled();
  });

  test("从设计中移除植物后可从植物库重新添加", async () => {
    render(<Workbench api={createApi()} />);

    await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "移除灌木月季" }));
    expect(screen.getByRole("button", { name: "添加灌木月季" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "添加灌木月季" }));
    expect(screen.getByLabelText("灌木月季数量")).toBeInTheDocument();
  });

  test("添加自定义植物后参与设计并标记为自定义", async () => {
    const api = createApi();
    render(<Workbench api={api} />);

    await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "添加自定义植物" }));
    await userEvent.type(screen.getByLabelText("自定义植物名称"), "无尽夏绣球");
    await userEvent.click(screen.getByRole("button", { name: "确认添加自定义植物" }));

    expect(await screen.findByLabelText("无尽夏绣球数量")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /保存设计/ }));
    await waitFor(() => expect(api.updateDesign).toHaveBeenCalled());
    const payload = api.updateDesign.mock.calls.at(-1)[1];
    expect(payload.state.customPlants.some((custom) => custom.name === "无尽夏绣球")).toBe(true);
    expect(payload.state.plants.some((plant) => plant.plantId.startsWith("custom-"))).toBe(true);
  });

  test("编辑硬景观结构：加平台、改宽度后布局随设计自动保存（不另存模板，没有「保存布局」）", async () => {
    const api = createApi();
    render(<Workbench api={api} editorOptions={{ autosaveDelayMs: 30 }} />);

    await screen.findByLabelText("交互式 3D 花园场景");
    expect(screen.queryByRole("button", { name: "保存布局" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    expect(screen.queryByRole("button", { name: /保存布局|另存为自定义布局/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "添加平台" }));

    // 添加后自动选中，上下文卡出现，可直接改尺寸
    expect(await screen.findByLabelText(/已选中平台/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("宽（米）"), { target: { value: "3.5" } });

    // 布局是设计文档的一部分：自动保存把 state.layout 一起 PUT 回去，目录模板不动
    await waitFor(() => expect(screen.getByLabelText("保存状态")).toHaveTextContent(/已自动保存/), { timeout: 3000 });
    expect(api.createTemplate).not.toHaveBeenCalled();
    expect(api.updateTemplate).not.toHaveBeenCalled();
    const designPayload = api.updateDesign.mock.calls.at(-1)[1];
    expect(designPayload.state.templateId).toBe("south-backyard-v1");
    expect(designPayload.state.layout.builtin).toBe(false);
    expect(designPayload.state.layout.structures.some((structure) => structure.kind === "platform" && structure.width === 3.5)).toBe(true);
    expect(screen.queryByText(/布局已修改但尚未保存/)).not.toBeInTheDocument();
  });

  test("调整挡土墙沿种植带宽度：选中即可改", async () => {
    const api = createApi();
    render(<Workbench api={api} />);

    await screen.findByLabelText("交互式 3D 花园场景");
    const scene = screen.getByLabelText("交互式 3D 花园场景");
    expect(scene).toHaveAttribute("data-scene-signature", expect.stringContaining("retaining-wall-bed:0:1.15:11.6"));

    // 通过建造面板添加种植床走一遍区域编辑链路（画布点选在 jsdom 中不可用）
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加种植床" }));
    expect(await screen.findByLabelText(/已选中种植床/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("深（米）"), { target: { value: "2.2" } });
    expect(scene.getAttribute("data-scene-signature")).toContain(":2.2");
  });

  test("种植/建造模式分离：左侧抽屉随模式切换", async () => {
    render(<Workbench api={createApi()} />);

    await screen.findByLabelText("绣球数量");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    expect(screen.queryByLabelText("绣球数量")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "恢复默认后院地形" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "添加挡土墙" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "种植模式" }));
    expect(await screen.findByLabelText("绣球数量")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "添加挡土墙" })).not.toBeInTheDocument();
  });

  test("恢复默认后院地形：找回挡土墙并丢弃临时添加的结构", async () => {
    render(<Workbench api={createApi()} />);

    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加平台" }));
    expect(scene.getAttribute("data-scene-signature")).toContain("platform-");

    await userEvent.click(screen.getByRole("button", { name: "恢复默认后院地形" }));
    expect(scene.getAttribute("data-scene-signature")).not.toContain("platform-");
    expect(scene.getAttribute("data-scene-signature")).toContain("retaining-wall");
  });

  test("结构高度可用步进按钮调整", async () => {
    render(<Workbench api={createApi()} />);

    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加挡土墙" }));
    expect(await screen.findByLabelText(/已选中挡土墙/)).toBeInTheDocument();

    // 默认高度 0.8，点两次增加 → 1.0
    await userEvent.click(screen.getByRole("button", { name: "增加高（米）" }));
    await userEvent.click(screen.getByRole("button", { name: "增加高（米）" }));
    expect(scene.getAttribute("data-scene-signature")).toContain(":1");
    expect(screen.getByLabelText("高（米）")).toHaveValue(1);
  });
});

describe("撤销 / 重做与快捷键", () => {
  const signature = (scene) => scene.getAttribute("data-scene-signature");

  test("整组向东移动后 ⌘Z 回到原坐标，⇧⌘Z 与 ⌃Y 再次东移", async () => {
    render(<Workbench api={createApi()} />);

    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    expect(signature(scene)).toContain("rose:-4.28:-0.7");
    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    await userEvent.click(screen.getByRole("button", { name: "整组向东移动" }));
    expect(signature(scene)).toContain("rose:-3.93:-0.7");

    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(signature(scene)).toContain("rose:-4.28:-0.7");
    expect(screen.getByText("已撤销：移动灌木月季")).toBeInTheDocument();

    await userEvent.keyboard("{Shift>}{Meta>}z{/Meta}{/Shift}");
    expect(signature(scene)).toContain("rose:-3.93:-0.7");
    expect(screen.getByText("已重做：移动灌木月季")).toBeInTheDocument();

    await userEvent.keyboard("{Control>}z{/Control}");
    expect(signature(scene)).toContain("rose:-4.28:-0.7");
    await userEvent.keyboard("{Control>}y{/Control}");
    expect(signature(scene)).toContain("rose:-3.93:-0.7");
  });

  test("撤销 / 重做按钮随历史启用；每次点击一条历史", async () => {
    render(<Workbench api={createApi()} />);

    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    const undoButton = screen.getByRole("button", { name: "撤销" });
    const redoButton = screen.getByRole("button", { name: "重做" });
    expect(undoButton).toBeDisabled();
    expect(redoButton).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    await userEvent.click(screen.getByRole("button", { name: "整组向东移动" }));
    await userEvent.click(screen.getByRole("button", { name: "整组向北移动" }));
    expect(undoButton).toBeEnabled();
    expect(undoButton).toHaveAttribute("title", expect.stringContaining("移动灌木月季"));
    expect(redoButton).toBeDisabled();

    await userEvent.click(undoButton);
    expect(signature(scene)).toContain("rose:-3.93:-0.7");
    expect(redoButton).toBeEnabled();
    await userEvent.click(undoButton);
    expect(signature(scene)).toContain("rose:-4.28:-0.7");
    expect(undoButton).toBeDisabled();

    await userEvent.click(redoButton);
    expect(signature(scene)).toContain("rose:-3.93:-0.7");
    expect(undoButton).toBeEnabled();
  });

  test("Delete 删除选中结构，⌘Z 找回", async () => {
    render(<Workbench api={createApi()} />);

    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加平台" }));
    expect(await screen.findByLabelText(/已选中平台/)).toBeInTheDocument();
    expect(signature(scene)).toContain("platform-");

    await userEvent.keyboard("{Delete}");
    expect(signature(scene)).not.toContain("platform-");
    expect(screen.queryByLabelText(/已选中平台/)).not.toBeInTheDocument();

    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(signature(scene)).toContain("platform-");
    expect(screen.getByText("已撤销：删除平台")).toBeInTheDocument();
  });

  test("输入框内按 Delete 不删除对象", async () => {
    render(<Workbench api={createApi()} />);

    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加平台" }));
    expect(await screen.findByLabelText(/已选中平台/)).toBeInTheDocument();

    await userEvent.click(screen.getByLabelText("宽（米）"));
    await userEvent.keyboard("{Delete}{Backspace}");
    expect(screen.getByLabelText(/已选中平台/)).toBeInTheDocument();
    expect(signature(scene)).toContain("platform-");
  });

  test("数量输入连续改动合并为一条历史", async () => {
    render(<Workbench api={createApi()} />);

    const countInput = await screen.findByLabelText("绣球数量");
    await userEvent.clear(countInput);
    await userEvent.type(countInput, "9");
    expect(countInput).toHaveValue(9);

    const undoButton = screen.getByRole("button", { name: "撤销" });
    await userEvent.click(undoButton);
    expect(screen.getByLabelText("绣球数量")).toHaveValue(3);
    expect(undoButton).toBeDisabled();
  });

  test("方向键微调选中植物：0.1m，Shift 0.5m", async () => {
    render(<Workbench api={createApi()} />);

    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    await userEvent.keyboard("{ArrowRight}");
    expect(signature(scene)).toContain("rose:-4.18:-0.7");
    await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
    expect(signature(scene)).toContain("rose:-3.68:-0.7");
    await userEvent.keyboard("{ArrowUp}");
    expect(signature(scene)).toContain("rose:-3.68:-0.8");

    // 一段连按合并为一条：一次撤销回到起点
    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(signature(scene)).toContain("rose:-4.28:-0.7");
    expect(screen.getByRole("button", { name: "撤销" })).toBeDisabled();
  });

  test("R 旋转选中结构 15°，⇧R 反向；台阶不可旋转", async () => {
    render(<Workbench api={createApi()} />);

    await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加挡土墙" }));
    expect(await screen.findByLabelText(/已选中挡土墙/)).toBeInTheDocument();
    expect(screen.getByLabelText("旋转（度）")).toHaveValue(0);

    await userEvent.keyboard("r");
    expect(screen.getByLabelText("旋转（度）")).toHaveValue(15);
    await userEvent.keyboard("{Shift>}r{/Shift}");
    expect(screen.getByLabelText("旋转（度）")).toHaveValue(0);
    await userEvent.keyboard("{Shift>}r{/Shift}");
    expect(screen.getByLabelText("旋转（度）")).toHaveValue(345);

    await userEvent.click(screen.getByRole("button", { name: "添加台阶" }));
    expect(await screen.findByLabelText(/已选中台阶/)).toBeInTheDocument();
    const undoButton = screen.getByRole("button", { name: "撤销" });
    await userEvent.keyboard("r");
    expect(undoButton).toHaveAttribute("title", expect.stringContaining("添加台阶"));
  });

  test("Esc 取消选中；? 切换快捷键说明且 Esc 先关说明", async () => {
    render(<Workbench api={createApi()} />);

    await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    expect(screen.getByLabelText("已选中灌木月季")).toBeInTheDocument();

    expect(screen.queryByRole("dialog", { name: "快捷键说明" })).not.toBeInTheDocument();
    await userEvent.keyboard("?");
    expect(screen.getByRole("dialog", { name: "快捷键说明" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "快捷键" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "快捷键说明" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("已选中灌木月季")).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("已选中灌木月季")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "快捷键" }));
    expect(screen.getByRole("dialog", { name: "快捷键说明" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "关闭快捷键说明" }));
    expect(screen.queryByRole("dialog", { name: "快捷键说明" })).not.toBeInTheDocument();
  });

  test("高度步进每次点击一条历史；键入连续合并", async () => {
    render(<Workbench api={createApi()} />);

    await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加挡土墙" }));
    expect(await screen.findByLabelText(/已选中挡土墙/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "增加高（米）" }));
    await userEvent.click(screen.getByRole("button", { name: "增加高（米）" }));
    expect(screen.getByLabelText("高（米）")).toHaveValue(1);
    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(screen.getByLabelText("高（米）")).toHaveValue(0.9);

    fireEvent.change(screen.getByLabelText("宽（米）"), { target: { value: "4.5" } });
    fireEvent.change(screen.getByLabelText("宽（米）"), { target: { value: "5" } });
    expect(screen.getByLabelText("宽（米）")).toHaveValue(5);
    await userEvent.click(screen.getByRole("button", { name: "撤销" }));
    expect(screen.getByLabelText("宽（米）")).toHaveValue(4);
    expect(screen.getByLabelText("高（米）")).toHaveValue(0.9);
  });

  test("恢复默认后院地形可撤销", async () => {
    render(<Workbench api={createApi()} />);

    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加平台" }));
    await userEvent.click(screen.getByRole("button", { name: "恢复默认后院地形" }));
    expect(signature(scene)).not.toContain("platform-");

    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(signature(scene)).toContain("platform-");
    expect(signature(scene)).toContain("retaining-wall");
    expect(screen.getByText("已撤销：恢复默认地形")).toBeInTheDocument();
  });

  test("自动保存不清空历史：加平台 → 「有改动」→「已自动保存」，撤销仍可用；⌘S 立即保存", async () => {
    const api = createApi();
    render(<Workbench api={api} editorOptions={{ autosaveDelayMs: 30 }} />);

    await screen.findByLabelText("交互式 3D 花园场景");
    const badge = screen.getByLabelText("保存状态");
    expect(badge).toHaveTextContent(/已自动保存/);
    const savesBefore = api.updateDesign.mock.calls.length;
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加平台" }));
    expect(badge).toHaveAttribute("data-status", "dirty");
    expect(badge).toHaveTextContent("有改动，稍后自动保存");
    const undoButton = screen.getByRole("button", { name: "撤销" });
    expect(undoButton).toBeEnabled();

    await waitFor(() => expect(badge).toHaveAttribute("data-status", "saved"), { timeout: 3000 });
    expect(api.updateDesign.mock.calls.length).toBe(savesBefore + 1);
    // 内置布局本来就有一个平台：新加的是第二个
    const platforms = (call) => call[1].state.layout.structures.filter((structure) => structure.kind === "platform").length;
    const builtinPlatforms = createBuiltinTemplate().structures.filter((structure) => structure.kind === "platform").length;
    expect(platforms(api.updateDesign.mock.calls.at(-1))).toBe(builtinPlatforms + 1);
    expect(undoButton).toBeEnabled();

    // 已是最新：⌘S 不再发请求；撤销后文档又变了 → ⌘S 立即写回（不等延迟）
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    await waitFor(() => expect(screen.getByText("设计已保存")).toBeInTheDocument());
    expect(api.updateDesign.mock.calls.length).toBe(savesBefore + 1);
    await userEvent.click(undoButton);
    expect(badge).toHaveAttribute("data-status", "dirty");
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    await waitFor(() => expect(api.updateDesign.mock.calls.length).toBe(savesBefore + 2));
    expect(platforms(api.updateDesign.mock.calls.at(-1))).toBe(builtinPlatforms);
    await waitFor(() => expect(badge).toHaveAttribute("data-status", "saved"));
  });

  test("自动保存失败：徽标显示失败并保留改动，恢复后重试成功", async () => {
    const api = createApi();
    api.updateDesign.mockRejectedValueOnce(new Error("网络断开"));
    render(<Workbench api={api} editorOptions={{ autosaveDelayMs: 30 }} />);

    await screen.findByLabelText("交互式 3D 花园场景");
    const badge = screen.getByLabelText("保存状态");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加平台" }));
    await waitFor(() => expect(badge).toHaveAttribute("data-status", "error"), { timeout: 3000 });
    expect(badge).toHaveTextContent("保存失败，将自动重试：网络断开");
    expect(screen.getByLabelText(/已选中平台/)).toBeInTheDocument();

    // 手动保存立即重试（不等退避计时器）
    await userEvent.click(screen.getByRole("button", { name: "保存设计" }));
    await waitFor(() => expect(badge).toHaveAttribute("data-status", "saved"), { timeout: 3000 });
    expect(screen.getByText("设计已保存")).toBeInTheDocument();
  });

  test("恢复版本是一条可撤销的历史", async () => {
    render(<Workbench api={createApi()} />);

    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "版本" }));
    await userEvent.click(screen.getByRole("button", { name: /保存版本/ }));
    expect(await screen.findByText("版本 1")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    await userEvent.click(screen.getByRole("button", { name: "整组向东移动" }));
    expect(signature(scene)).toContain("rose:-3.93:-0.7");

    await userEvent.click(screen.getByRole("button", { name: "恢复版本 1" }));
    expect(signature(scene)).toContain("rose:-4.28:-0.7");
    expect(screen.getByRole("button", { name: "撤销" })).toHaveAttribute("title", expect.stringContaining("恢复版本 1"));
    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(signature(scene)).toContain("rose:-3.93:-0.7");
  });

  test("拖拽进行中（interactionStore.drag 非空）快捷键全部放行；拖拽结束后恢复", async () => {
    render(<Workbench api={createApi()} />);

    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    await userEvent.click(screen.getByRole("button", { name: "整组向东移动" }));
    expect(signature(scene)).toContain("rose:-3.93:-0.7");

    interactionStore.setState({
      drag: {
        target: { kind: "plant", id: "rose", index: 0, scope: "single" },
        mode: "pointer",
        offset: { dx: 0, dz: 0 },
        grabHeight: 0,
        last: null,
        pointerId: 1
      }
    });
    try {
      await userEvent.keyboard("{Meta>}z{/Meta}");
      expect(signature(scene)).toContain("rose:-3.93:-0.7");
      await userEvent.keyboard("{Escape}");
      expect(screen.getByLabelText(/已选中灌木月季/)).toBeInTheDocument();
    } finally {
      resetInteraction();
    }

    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(signature(scene)).toContain("rose:-4.28:-0.7");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText(/已选中灌木月季/)).not.toBeInTheDocument();
  });

  test("布局名称连续键入合并为一条历史（onMeta 走 setTemplateMeta）", async () => {
    render(<Workbench api={createApi()} />);

    await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    const nameInput = screen.getByLabelText("布局名称");
    expect(nameInput).toHaveValue("南向后院（李子树 + 挡土墙）");
    await userEvent.type(nameInput, "改版");
    expect(nameInput).toHaveValue("南向后院（李子树 + 挡土墙）改版");

    const undoButton = screen.getByRole("button", { name: "撤销" });
    expect(undoButton).toHaveAttribute("title", expect.stringContaining("修改布局名称"));
    await userEvent.click(undoButton);
    expect(nameInput).toHaveValue("南向后院（李子树 + 挡土墙）");
    expect(undoButton).toBeDisabled();
  });
});

describe("表面与平面符号（阶段 2A 集成）", () => {
  const signature = (scene) => scene.getAttribute("data-scene-signature");
  const transfer = (payload) => ({
    types: [PALETTE_MIME],
    getData: (type) => (type === PALETTE_MIME ? encodePalettePayload(payload) : ""),
    dropEffect: "none"
  });

  test("建造面板「添加小径」：默认矩形表面、选中卡带「表面类型」下拉；改成铺装后签名跟着变；删除后签名恢复", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    // 内置模板的中央小径已是表面段（第 4 段）
    expect(signature(scene).split("§")[3]).toMatch(/^stair-path:0:0\.65:0:0:polygon:path:/);

    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    for (const label of ["添加小径", "添加铺装", "添加砾石", "添加草坪", "添加木平台"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
    await userEvent.click(screen.getByRole("button", { name: "添加小径" }));
    expect(await screen.findByLabelText("已选中小径 1")).toBeInTheDocument();
    expect(screen.getByText("表面 · 小径")).toBeInTheDocument();
    expect(signature(scene)).toMatch(/§[^§]*\|surface-\d+:-?[\d.]+:-?[\d.]+:3:0\.9:rectangle:path:$/);
    expect(screen.getByRole("button", { name: "撤销" })).toHaveAttribute("title", expect.stringContaining("添加小径"));

    const select = screen.getByLabelText("表面类型");
    expect(select).toHaveValue("path");
    await userEvent.selectOptions(select, "paving");
    expect(select).toHaveValue("paving");
    expect(signature(scene)).toMatch(/surface-\d+:[^§|]*:rectangle:paving:$/);
    expect(screen.getByRole("button", { name: "撤销" })).toHaveAttribute("title", expect.stringContaining("修改小径 1"));

    fireEvent.change(screen.getByLabelText("宽（米）"), { target: { value: "4" } });
    expect(signature(scene)).toMatch(/surface-\d+:-?[\d.]+:-?[\d.]+:4:0\.9:rectangle:paving:$/);

    await userEvent.click(screen.getByRole("button", { name: "删除小径 1" }));
    expect(signature(scene)).not.toContain("surface-");
    expect(screen.queryByLabelText("已选中小径 1")).not.toBeInTheDocument();
    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(signature(scene)).toContain("surface-");
    expect(screen.getByText("已撤销：删除小径 1")).toBeInTheDocument();
  });

  test("拖入木平台 payload：落在画布上、选中并显示表面卡，状态栏提示", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));

    const drop = createEvent.drop(scene, { dataTransfer: transfer({ kind: "surface", surface: "deck" }) });
    fireEvent(scene, drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(await screen.findByLabelText("已选中木平台 1")).toBeInTheDocument();
    expect(screen.getByLabelText("表面类型")).toHaveValue("deck");
    expect(signature(scene)).toMatch(/surface-\d+:-?[\d.]+:-?[\d.]+:3:2\.4:rectangle:deck:$/);
    expect(screen.getByText("已把木平台 1放到画布上")).toBeInTheDocument();
    expect(screen.getByLabelText("保存状态")).toHaveAttribute("data-status", "dirty");
  });

  test("平面视角多出「平面符号」开关：切换只改画法，签名不变；回到环绕视角后开关消失", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    expect(screen.queryByRole("button", { name: "平面符号" })).not.toBeInTheDocument();
    try {
      await userEvent.click(screen.getByRole("button", { name: "俯视视角" }));
      const before = signature(scene);
      const toggle = screen.getByRole("button", { name: "平面符号" });
      expect(toggle).toHaveAttribute("aria-pressed", "false");
      await userEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-pressed", "true");
      expect(interactionStore.getState().planStyle).toBe("symbols");
      expect(signature(scene)).toBe(before);
      expect(screen.getByRole("button", { name: "吸附" })).toHaveAttribute("aria-pressed", "true");

      await userEvent.click(screen.getByRole("button", { name: "环绕视角" }));
      expect(screen.queryByRole("button", { name: "平面符号" })).not.toBeInTheDocument();
    } finally {
      resetInteraction();
    }
  });
});

describe("从库拖入画布（SEAM:drop-zone）与不叠放的落点", () => {
  const signature = (scene) => scene.getAttribute("data-scene-signature");
  // jsdom 没有 DataTransfer：testing-library 会把这个对象原样挂到事件上
  const transfer = (payload) => ({
    types: [PALETTE_MIME],
    getData: (type) => (type === PALETTE_MIME ? encodePalettePayload(payload) : ""),
    dropEffect: "none"
  });
  const firstSpecimen = (scene, plantId) => signature(scene).match(new RegExp(`${plantId}-1:(-?[\\d.]+):(-?[\\d.]+)`)).slice(1, 3);
  const structureCenters = (scene, kind) =>
    [...signature(scene).matchAll(new RegExp(`${kind}-\\d+:${kind}:(-?[\\d.]+):(-?[\\d.]+)`, "g"))].map((match) => match.slice(1, 3));

  test("把植物库的灌木月季拖到画布：无相机桥时落在 nextDropPoint，数量输入与选中卡立即出现", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "移除灌木月季" }));
    expect(signature(scene)).not.toContain("rose:");

    const payload = { kind: "plant", plantId: "rose" };
    fireEvent.dragEnter(scene, { dataTransfer: transfer(payload) });
    fireEvent.dragOver(scene, { dataTransfer: transfer(payload) });
    expect(scene).toHaveClass("is-drop-target");
    fireEvent.drop(scene, { dataTransfer: transfer(payload) });

    expect(scene).not.toHaveClass("is-drop-target");
    expect(screen.getByLabelText("灌木月季数量")).toBeInTheDocument();
    expect(screen.getByLabelText(/已选中灌木月季/)).toBeInTheDocument();
    // 第一个种植床中心 (-3.9, -0.55) 没被占用 → 落在那里
    expect(firstSpecimen(scene, "rose")).toEqual(["-3.9", "-0.55"]);
    expect(screen.getByText("已把灌木月季放到画布上")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "撤销" })).toHaveAttribute("title", expect.stringContaining("添加灌木月季"));
  });

  test("拖入平台 payload：选中平台并标记有改动；不带本应用 MIME 的拖入不拦截", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));

    const foreign = createEvent.drop(scene, { dataTransfer: { types: ["Files"], getData: () => "" } });
    fireEvent(scene, foreign);
    expect(foreign.defaultPrevented).toBe(false);
    expect(signature(scene)).not.toContain("platform-");

    const drop = createEvent.drop(scene, { dataTransfer: transfer({ kind: "structure", structureKind: "platform" }) });
    fireEvent(scene, drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(await screen.findByLabelText(/已选中平台/)).toBeInTheDocument();
    expect(signature(scene)).toContain("platform-");
    expect(screen.getByLabelText("保存状态")).toHaveAttribute("data-status", "dirty");
  });

  test("连续点击两个植物库按钮：两组的第 1 株不再落在同一点", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "移除灌木月季" }));
    await userEvent.click(screen.getByRole("button", { name: "移除绣球" }));

    await userEvent.click(screen.getByRole("button", { name: "添加绣球" }));
    expect(screen.getByLabelText("绣球数量")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "添加灌木月季" }));
    expect(screen.getByLabelText("灌木月季数量")).toBeInTheDocument();

    const hydrangea = firstSpecimen(scene, "hydrangea");
    const rose = firstSpecimen(scene, "rose");
    expect(hydrangea).toEqual(["-3.9", "-0.55"]);
    expect(rose).not.toEqual(hydrangea);
    const distance = Math.hypot(Number(rose[0]) - Number(hydrangea[0]), Number(rose[1]) - Number(hydrangea[1]));
    expect(distance).toBeGreaterThanOrEqual(1 - 1e-6);
  });

  test("连续添加两个平台：第二个不叠在第一个上，也不叠在既有结构中心", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加平台" }));
    await userEvent.click(screen.getByRole("button", { name: "添加平台" }));

    const centers = structureCenters(scene, "platform");
    expect(centers).toHaveLength(2);
    expect(centers[0]).not.toEqual(centers[1]);
    expect(centers).not.toContainEqual(["0", "0"]);
  });
});

describe("多边形绘制与顶点编辑（阶段 2A 阶段 3）", () => {
  const signature = (scene) => scene.getAttribute("data-scene-signature");

  test("建造面板「添加多边形种植床」（无画布时放默认多边形）：选中卡显示顶点数、顶点行可选、方向键微调顶点、删除顶点、三角形拒绝再删", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    for (const label of ["添加多边形种植床", "添加多边形禁植区", "添加种植床", "添加矩形禁植区", "添加圆形禁植区"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
    await userEvent.click(screen.getByRole("button", { name: "添加多边形种植床" }));
    expect(await screen.findByLabelText("已选中种植床 3")).toBeInTheDocument();
    expect(screen.getByLabelText("多边形信息")).toHaveTextContent("顶点 4 个");
    expect(screen.queryByLabelText("宽（米）")).not.toBeInTheDocument();
    expect(signature(scene)).toMatch(/\|bed-\d+:-?[\d.]+:-?[\d.]+:0:0:polygon::-?[\d.]+\/-?[\d.]+;/);
    expect(screen.getByRole("button", { name: "撤销" })).toHaveAttribute("title", expect.stringContaining("添加多边形种植床"));
    expect(screen.getByText("已添加种植床 3")).toBeInTheDocument();

    // 选中顶点 1 → 顶点 X / Z 输入；→ 键把顶点向东挪 0.1（顶点吸 0.1m 网格）
    await userEvent.click(screen.getByRole("button", { name: "选择顶点 1" }));
    const before = Number(screen.getByLabelText("顶点 X").value);
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByLabelText("顶点 X")).toHaveValue(Math.round((before + 0.1) * 10) / 10);
    expect(screen.getByRole("button", { name: "撤销" })).toHaveAttribute("title", expect.stringContaining("移动种植床 3顶点"));
    expect(signature(scene)).toContain("polygon::");

    // 删除顶点 → 三角形；再按 Delete 拒绝并提示，床还在
    await userEvent.click(screen.getByRole("button", { name: "删除顶点" }));
    expect(screen.getByLabelText("多边形信息")).toHaveTextContent("顶点 3 个");
    expect(screen.getByLabelText("已选中种植床 3")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "选择顶点 2" }));
    await userEvent.keyboard("{Delete}");
    expect(screen.getByLabelText("多边形信息")).toHaveTextContent("顶点 3 个");
    expect(screen.getByLabelText("已选中种植床 3")).toBeInTheDocument();
    expect(screen.getByText("多边形至少保留 3 个顶点，不能再删")).toBeInTheDocument();

    // 取消选择顶点后 Delete 删整个床
    await userEvent.click(screen.getByRole("button", { name: "取消选择顶点" }));
    await userEvent.keyboard("{Delete}");
    expect(screen.queryByLabelText("已选中种植床 3")).not.toBeInTheDocument();
    expect(signature(scene)).not.toContain("bed-");
  });

  test("「添加多边形禁植区」→ 已选中禁植区 1；「添加种植床」→「转为多边形」→ 顶点 4 个，宽 / 深输入消失，可撤销", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加多边形禁植区" }));
    expect(await screen.findByLabelText("已选中禁植区 1")).toBeInTheDocument();
    expect(screen.getByLabelText("多边形信息")).toHaveTextContent("顶点 4 个");
    expect(signature(scene)).toMatch(/exclusion-\d+:-?[\d.]+:-?[\d.]+:0:0:polygon::/);

    await userEvent.click(screen.getByRole("button", { name: "添加种植床" }));
    expect(await screen.findByLabelText(/已选中种植床/)).toBeInTheDocument();
    expect(screen.getByLabelText("宽（米）")).toHaveValue(2.4);
    await userEvent.click(screen.getByRole("button", { name: "转为多边形" }));
    expect(screen.getByLabelText("多边形信息")).toHaveTextContent("顶点 4 个 · 面积 3.36 m²");
    expect(screen.queryByLabelText("宽（米）")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "转为多边形" })).not.toBeInTheDocument();
    expect(signature(scene)).toMatch(/bed-\d+:-?[\d.]+:-?[\d.]+:0:0:polygon::-1\.2\/-0\.7;1\.2\/-0\.7;1\.2\/0\.7;-1\.2\/0\.7/);
    expect(screen.getByRole("button", { name: "撤销" })).toHaveAttribute("title", expect.stringContaining("转为多边形"));
    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(screen.getByLabelText("宽（米）")).toHaveValue(2.4);
    expect(signature(scene)).toMatch(/bed-\d+:-?[\d.]+:-?[\d.]+:2\.4:1\.4:rectangle::/);
  });

  test("表面按钮无画布时仍放默认矩形；绘制中（interactionStore.draw 非空）工具条换成绘制提示、快捷键放行", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加砾石" }));
    expect(await screen.findByLabelText("已选中砾石 1")).toBeInTheDocument();
    expect(signature(scene)).toMatch(/surface-\d+:-?[\d.]+:-?[\d.]+:2\.4:1\.8:rectangle:gravel:$/);
    expect(screen.getByRole("button", { name: "转为多边形" })).toBeInTheDocument();

    act(() => {
      interactionStore.setState({ draw: { spec: { areaKind: "surface", surface: "path" }, points: [[1, 2]], cursor: null, closable: false } });
    });
    try {
      expect(document.querySelector(".scene-view-hint")).toHaveTextContent("Enter 闭合");
      await userEvent.keyboard("{Delete}");
      expect(screen.getByLabelText("已选中砾石 1")).toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
      expect(screen.getByLabelText("已选中砾石 1")).toBeInTheDocument();
    } finally {
      resetInteraction();
    }
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("已选中砾石 1")).not.toBeInTheDocument();
  });
});

describe("同物种多组（阶段 2B F6）", () => {
  const signature = (scene) => scene.getAttribute("data-scene-signature");

  test("再次「添加灌木月季」得到第二组「灌木月季 #2」：两行并存、植物库仍列出该物种、单株 id 以组 id 为前缀", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    expect(screen.getByLabelText("灌木月季数量")).toHaveValue(4);

    await userEvent.click(screen.getByRole("button", { name: "添加灌木月季" }));
    expect(screen.getByLabelText("灌木月季数量")).toHaveValue(4);
    expect(screen.getByLabelText("灌木月季 #2数量")).toHaveValue(3);
    expect(screen.getByRole("button", { name: "选择灌木月季" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "选择灌木月季 #2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "添加灌木月季" })).toBeInTheDocument();
    // 新组被选中，选中卡显示带后缀的名字
    expect(screen.getByLabelText("已选中灌木月季 #2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "撤销" })).toHaveAttribute("title", expect.stringContaining("添加灌木月季"));
    // 场景签名：第一组的单株 id 不变（rose-1），第二组的单株 id 以时间戳组 id 为前缀
    expect(signature(scene)).toMatch(/:rose-1:-5:-1\.3/);
    expect(signature(scene)).toMatch(/rose-[0-9a-z]+-1:/);
  });

  test("改第二组数量不影响第一组；「移除灌木月季 #2」后第一组仍在；保存时两条 plantId 'rose' 且 id 不同", async () => {
    const api = createApi();
    render(<Workbench api={api} />);
    await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "添加灌木月季" }));

    fireEvent.change(screen.getByLabelText("灌木月季 #2数量"), { target: { value: "5" } });
    expect(screen.getByLabelText("灌木月季 #2数量")).toHaveValue(5);
    expect(screen.getByLabelText("灌木月季数量")).toHaveValue(4);
    expect(screen.getByRole("button", { name: "撤销" })).toHaveAttribute("title", expect.stringContaining("修改灌木月季 #2数量"));

    await userEvent.click(screen.getByRole("button", { name: /保存设计/ }));
    await waitFor(() => expect(api.updateDesign).toHaveBeenCalled());
    const payload = api.updateDesign.mock.calls.at(-1)[1];
    const roses = payload.state.plants.filter((plant) => plant.plantId === "rose");
    expect(roses).toHaveLength(2);
    expect(roses[0].id).toBe("rose");
    expect(roses[1].id).toMatch(/^rose-[0-9a-z]+$/);
    expect(roses.map((plant) => plant.count)).toEqual([4, 5]);
    expect(roses[1].specimens.every((specimen) => specimen.id.startsWith(`${roses[1].id}-`))).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "移除灌木月季 #2" }));
    expect(screen.queryByLabelText("灌木月季 #2数量")).not.toBeInTheDocument();
    expect(screen.getByLabelText("灌木月季数量")).toHaveValue(4);
    expect(screen.getByRole("button", { name: "撤销" })).toHaveAttribute("title", expect.stringContaining("移除灌木月季 #2"));

    await userEvent.click(screen.getByRole("button", { name: "撤销" }));
    expect(screen.getByLabelText("灌木月季 #2数量")).toHaveValue(5);
  });
});

describe("多选 / 复制（阶段 2B F4）", () => {
  const signature = (scene) => scene.getAttribute("data-scene-signature");

  test("Ctrl + 点击植物列表两行 → 「已选中 2 个对象」→ 删除所选一次删两组 → ⌘Z 全部找回", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    expect(screen.getByLabelText("已选中灌木月季")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "选择绣球" }), { ctrlKey: true });
    expect(await screen.findByLabelText("已选中 2 个对象")).toBeInTheDocument();
    expect(screen.queryByLabelText("已选中灌木月季")).not.toBeInTheDocument();
    // 再 Ctrl + 点击已在集合里的行 → 取消加选，回到单选卡
    fireEvent.click(screen.getByRole("button", { name: "选择绣球" }), { metaKey: true });
    expect(screen.getByLabelText("已选中灌木月季")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "选择绣球" }), { ctrlKey: true });
    expect(await screen.findByLabelText("已选中 2 个对象")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "删除所选" }));
    expect(screen.queryByLabelText("灌木月季数量")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("绣球数量")).not.toBeInTheDocument();
    expect(signature(scene)).not.toContain("rose:");
    expect(screen.queryByLabelText("已选中 2 个对象")).not.toBeInTheDocument();
    expect(screen.getByText("已删除 2 个对象")).toBeInTheDocument();

    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(screen.getByLabelText("灌木月季数量")).toBeInTheDocument();
    expect(screen.getByLabelText("绣球数量")).toBeInTheDocument();
    expect(signature(scene)).toContain("rose:-4.28:-0.7");
    expect(screen.getByText("已撤销：删除 2 个对象")).toBeInTheDocument();
  });

  test("Esc 先取消加选再取消选中；Delete 在多选时一次删除", async () => {
    render(<Workbench api={createApi()} />);
    await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    fireEvent.click(screen.getByRole("button", { name: "选择绣球" }), { ctrlKey: true });
    expect(await screen.findByLabelText("已选中 2 个对象")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByLabelText("已选中灌木月季")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText(/已选中/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "选择灌木月季" }));
    fireEvent.click(screen.getByRole("button", { name: "选择绣球" }), { ctrlKey: true });
    expect(await screen.findByLabelText("已选中 2 个对象")).toBeInTheDocument();
    await userEvent.keyboard("{Delete}");
    expect(screen.queryByLabelText("灌木月季数量")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("绣球数量")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "撤销" })).toHaveAttribute("title", expect.stringContaining("删除 2 个对象"));
  });

  test("建造模式添加平台后 ⌘D：签名里两个 platform- 结构，副本偏移 (0.5, 0.5) 并被选中", async () => {
    render(<Workbench api={createApi()} />);
    const scene = await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.click(screen.getByRole("button", { name: "建造模式" }));
    await userEvent.click(screen.getByRole("button", { name: "添加平台" }));
    expect(await screen.findByLabelText(/已选中平台/)).toBeInTheDocument();

    const platforms = (text) => [...text.matchAll(/(platform-[^:|§]+):platform:([-\d.]+):([-\d.]+)/g)].map((match) => ({ id: match[1], x: Number(match[2]), z: Number(match[3]) }));
    expect(platforms(signature(scene))).toHaveLength(1);
    const [original] = platforms(signature(scene));

    await userEvent.keyboard("{Meta>}d{/Meta}");
    const after = platforms(signature(scene));
    expect(after).toHaveLength(2);
    expect(after[0]).toEqual(original);
    expect(after[1].id).not.toBe(original.id);
    expect(after[1].x).toBeCloseTo(original.x + 0.5);
    expect(after[1].z).toBeCloseTo(original.z + 0.5);
    expect(screen.getByLabelText("已选中平台副本")).toBeInTheDocument();
    expect(screen.getByText(/已复制 1 个对象/)).toBeInTheDocument();

    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(platforms(signature(scene))).toHaveLength(1);
    expect(screen.getByText("已撤销：复制 1 个对象")).toBeInTheDocument();
  });

  test("⌘A 全选植物组 → 多选卡显示总数；M 切换工具条「框选模式」", async () => {
    render(<Workbench api={createApi()} />);
    await screen.findByLabelText("交互式 3D 花园场景");
    await userEvent.keyboard("{Meta>}a{/Meta}");
    const count = document.querySelectorAll(".plant-row").length;
    expect(count).toBeGreaterThan(2);
    expect(await screen.findByLabelText(`已选中 ${count} 个对象`)).toBeInTheDocument();
    expect(screen.getByText(`已全选 ${count} 个对象`)).toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: "框选模式" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await userEvent.keyboard("m");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(interactionStore.getState().marqueeMode).toBe(true);
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    resetInteraction();
  });
});

describe("植物刷（阶段 2B F5）", () => {
  test("选中植物组后按住 B 装刷（工具条换成刷种提示）、松开收刷；面板「用灌木月季刷种」为粘性刷，Esc 退出且保留选中", async () => {
    // 按住 / 松开跨两次 keyboard 调用：用同一个 user-event 实例保持键盘状态
    const user = userEvent.setup();
    render(<Workbench api={createApi()} />);
    await screen.findByLabelText("交互式 3D 花园场景");
    const hint = () => document.querySelector(".scene-view-hint").textContent;
    // 没选中植物时 B 不装刷
    await user.keyboard("{b>}");
    expect(interactionStore.getState().brush ?? null).toBeNull();
    await user.keyboard("{/b}");

    await user.click(screen.getByRole("button", { name: "选择灌木月季" }));
    await user.keyboard("{b>}");
    expect(interactionStore.getState().brush).toEqual({ groupId: "rose", plantId: "rose", spacingM: 1, sticky: false });
    expect(hint()).toBe("沿种植床拖动落株 · 松开 B / Esc 结束");
    expect(screen.getByText(/植物刷/)).toBeInTheDocument();
    await user.keyboard("{/b}");
    expect(interactionStore.getState().brush).toBeNull();
    expect(hint()).not.toContain("落株");

    const button = screen.getByRole("button", { name: "用灌木月季刷种" });
    await user.click(button);
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(interactionStore.getState().brush).toMatchObject({ groupId: "rose", sticky: true });
    expect(hint()).toContain("落株");
    await user.keyboard("{Escape}");
    expect(interactionStore.getState().brush).toBeNull();
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByLabelText("已选中灌木月季")).toBeInTheDocument();
    // 说明弹层里有 B 的一行
    await user.keyboard("?");
    expect(screen.getByRole("dialog", { name: "快捷键说明" })).toHaveTextContent("B（按住）");
    await user.keyboard("{Escape}");
    resetInteraction();
  });
});

describe("Workbench：多选行高亮（F4）", () => {
  test("⌘ + 点击第二行加选：主选中行 .active、加选行 .in-set，卡片「已选中 2 个对象」", async () => {
    render(<Workbench api={createApi()} />);
    await screen.findByLabelText("交互式 3D 花园场景");
    const user = userEvent.setup();
    const row = (name) => screen.getByRole("button", { name: `选择${name}` }).closest(".plant-row");
    await user.click(screen.getByRole("button", { name: "选择灌木月季" }));
    expect(row("灌木月季")).toHaveClass("active");
    await user.keyboard("{Meta>}");
    await user.click(screen.getByRole("button", { name: "选择绣球" }));
    await user.keyboard("{/Meta}");
    expect(screen.getByLabelText("已选中 2 个对象")).toBeInTheDocument();
    // 对齐行：可见的「对齐」标签，图标键的 aria-label 冻结、title 带方位（上 = 北）
    expect(screen.getByLabelText("对齐")).toHaveTextContent("对齐");
    expect(screen.getByRole("button", { name: "上对齐" })).toHaveAttribute("title", "上对齐（北）");
    expect(screen.getByRole("button", { name: "左对齐" })).toHaveAttribute("title", "左对齐（西）");
    expect(row("灌木月季")).toHaveClass("active");
    expect(row("绣球")).toHaveClass("in-set");
    expect(row("绣球")).not.toHaveClass("active");
    // 状态胶囊带 title：过长的状态悬停可读全
    const pill = document.querySelector(".status-pill");
    expect(pill).toHaveAttribute("title", pill.textContent);
  });
});
