import { chromium } from "playwright";

const baseUrl = process.env.GARDEN_VERIFY_URL || "http://127.0.0.1:5173/";

const browser = await chromium.launch({ headless: true });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "花境设计工作台" }).waitFor({ state: "visible", timeout: 10000 });

  // 版本：右侧「版本」页保存版本
  await page.getByRole("button", { name: "版本", exact: true }).click();
  await page.getByRole("button", { name: "保存版本" }).click();
  await page.getByText("版本 1").first().waitFor({ state: "visible", timeout: 10000 });

  // 效果图：brief / 人工评审 / mock 生成链路
  await page.getByRole("button", { name: "效果图", exact: true }).click();
  await page.getByRole("button", { name: "复制设计 brief" }).waitFor({ state: "visible", timeout: 10000 });
  await page.getByLabel("验证图片 URL").fill("https://example.test/garden-validation.png");
  await page.getByRole("button", { name: "符合设计" }).click();
  await page.getByRole("button", { name: "布局标签" }).click();
  await page.getByRole("button", { name: "保存评审记录" }).click();
  await page.locator(".validation-card").first().waitFor({ state: "visible", timeout: 10000 });

  const providerSelect = page.getByLabel("选择图像服务");
  await providerSelect.waitFor({ state: "visible", timeout: 10000 });
  await providerSelect.selectOption("mock");
  await page.getByRole("button", { name: "生成效果图" }).click();
  await page.locator(".validation-card img").first().waitFor({ state: "visible", timeout: 30000 });

  // 清单
  await page.getByRole("button", { name: "清单", exact: true }).click();
  await page.getByRole("heading", { name: "种植清单" }).waitFor({ state: "visible", timeout: 10000 });

  // 无模式交互：选中植物 → 上下文卡出现 → 整组微调 → 场景签名变化
  const scene = page.getByLabel("交互式 3D 花园场景");
  const before = await scene.getAttribute("data-scene-signature");
  await page.getByRole("button", { name: "选择灌木月季" }).click();
  await page.getByLabel(/已选中灌木月季/).waitFor({ state: "visible", timeout: 10000 });
  await page.getByRole("button", { name: "整组向东移动" }).click();
  const after = await scene.getAttribute("data-scene-signature");
  if (before === after) throw new Error("expected scene signature to change after nudging plant");

  // 建造模式：加平台 → 高度步进 → 恢复默认地形 → 布局随设计自动保存（阶段 3 单文档：没有「保存布局」）
  await page.getByRole("button", { name: "建造模式" }).click();
  await page.getByRole("button", { name: "添加平台" }).click();
  await page.getByLabel(/已选中平台/).waitFor({ state: "visible", timeout: 10000 });
  await page.getByRole("button", { name: "增加高（米）" }).click();
  const saveState = page.getByLabel("保存状态");
  if ((await page.locator("header").getByRole("button", { name: "保存布局" }).count()) !== 0) throw new Error("「保存布局」按钮不应再存在（布局随设计自动保存）");
  await page.getByRole("button", { name: "恢复默认后院地形" }).click();
  await saveState.filter({ hasText: /已自动保存/ }).waitFor({ state: "visible", timeout: 10000 });
  const savedDesigns = await page.evaluate(async () => (await fetch("/api/designs")).json());
  const savedName = await page.getByLabel("选择设计").inputValue();
  const saved = savedDesigns.find((design) => design.id === savedName) || savedDesigns[0];
  if (!saved?.state?.layout) throw new Error("自动保存后设计应自带布局（state.layout）");
  // 内置布局本来就带一个平台：恢复默认地形后平台数要回到内置模板的数量
  const builtin = await page.evaluate(async () => (await fetch("/api/garden-template")).json());
  const platforms = (template) => template.structures.filter((structure) => structure.kind === "platform").length;
  if (platforms(saved.state.layout) !== platforms(builtin)) throw new Error(`恢复默认地形后平台数应回到内置的 ${platforms(builtin)}，得到 ${platforms(saved.state.layout)}`);

  console.log("closed-loop smoke: 版本、brief、评审记录、效果图、清单、无模式植物编辑与布局自动保存链路全部通过");
} finally {
  await browser.close();
}
