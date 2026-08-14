# 花境设计工作台（Garden Design Workbench）

面向园艺爱好者的本地优先花境设计工具：自由 DIY 花园布局与植物搭配，实时获得基于植物习性的规则反馈，通过 AI 生成效果图直观预览设计，并以版本方式持续迭代。

- **Go API + SQLite**：设计、不可变版本、花园模板、46 种植物档案、属性驱动规则引擎、图像验证记录、种植清单。
- **React/Vite 前端**（中文）：满屏 3D 画布的"自建家园"式编辑器 —— 地形台地、挡土墙/台阶/围栏等硬景观、种植床与植物全部可点选拖拽编辑（俯视角即平面布局视图），实时规则反馈、AI 效果图生成与评审、版本对比、种植清单。

架构说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，最近一轮迭代详情见 [docs/ITERATION-REPORT.md](docs/ITERATION-REPORT.md)。

## 本地运行

macOS：

```bash
./scripts/local-test-macos.sh
```

Windows PowerShell：

```powershell
.\scripts\local-test-windows.ps1
```

脚本会在缺少 `node_modules` 时自动安装依赖，启动 Go API 与 Vite 前端，退出时停止两个进程。macOS 脚本只使用本地 Go 工具链（优先 `GOROOT/bin/go`，并设 `GOTOOLCHAIN=local`）。

手动启动：

```bash
go run ./cmd/server
npm run dev
```

打开 `npm run dev` 显示的地址即可。前端把 `/api` 代理到 `http://127.0.0.1:8791`。

## AI 效果图

在启动后端**之前**配置任一环境变量即可启用对应图像服务（费用自付）：

```bash
export GEMINI_API_KEY=...   # Google Gemini（gemini-3.1-flash-image）
export OPENAI_API_KEY=...   # OpenAI（gpt-image-2）
```

生成时默认把 3D 场景截图作为底图（img2img），让效果图尽量保持设计布局。未配置任何 key 时，可用「本地占位图」provider 演练完整流程（零费用），也可以继续使用手动 ChatGPT 工作流：复制设计 brief / 交接指令 → 外部生成 → 上传或粘贴图片 URL → 记录评审结论与差异标签。

效果图定位为**氛围级参考**，不是逐株精确的施工图；种植清单为咨询性质，落地采购前请先解决所有硬性警告。

## 测试

```bash
go test ./...
npm test
npm run build
```

本地 API 与 Vite 同时运行时，还可执行真实浏览器检查：

```bash
npm run verify:scene
npm run verify:closed-loop
```
