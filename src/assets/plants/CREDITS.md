# 植物 glTF 资产来源与许可

本目录（`src/assets/plants/`）里的一切第三方资产都必须登记在这里：来源 URL、作者、许可证、下载日期、
落地状态。只接受 CC0 / CC-BY（CC-BY 必须署名，写进 `manifest.json` 的 `author`）；NC / ND 一律不收。
运行时不会请求任何外部 URL——所有模型都随构建打包（`models/*.glb` → `import.meta.glob` 的 `?url`）。

## 已获取（2026-09-04）

| 物种 id | 资产 | 来源 | 作者 | 许可 | 文件 | 状态 |
|---|---|---|---|---|---|---|
| `fern`（观赏蕨） | Poly Haven **Fern 02**（四丛真实扫描蕨，1k 贴图，6,232 面） | https://polyhaven.com/a/fern_02 （API：https://api.polyhaven.com/files/fern_02） | Rob Tuytel（扫描）、Rico Cilliers（建模） | **CC0 1.0**（Poly Haven 全站 CC0） | `incoming/fern_02/`（原始 glTF：`fern_02_1k.gltf` 6.9 KB、`fern_02.bin` 176 KB、`textures/fern_02_diff_1k.jpg` 316 KB、`textures/fern_02_nor_gl_1k.jpg` 367 KB、`textures/fern_02_arm_1k.jpg` 280 KB，合计 ≈ 1.15 MB，每个文件 md5 已按 API 校验） | **未接入**（见下） |

下载 URL（逐文件）：
- https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/fern_02/fern_02_1k.gltf
- https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/fern_02/fern_02.bin （所有分辨率共用同一 .bin）
- https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fern_02/fern_02_diff_1k.jpg
- https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fern_02/fern_02_nor_gl_1k.jpg
- https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fern_02/fern_02_arm_1k.jpg

结构：4 个根节点 `fern_02_a` / `fern_02_b` / `fern_02_c` / `fern_02_d`（各一丛，真实高度 0.21–0.43 m，冠幅 0.55–0.99 m），
共用一个材质 `fern_02`（`alphaMode: MASK`，`alphaCutoff 0.5`，双面）。适合清单的 `variants` 轮换（每株换一丛）。

## 为什么 `manifest.json` 目前为空

1. Poly Haven 只提供 **多文件 glTF**（.gltf + .bin + 外部贴图），不是单个 .glb；本轮约定：没有 `@gltf-transform` 时只允许
   直接收录"已经是单个 ≤ 3 MB 且内嵌贴图的 .glb"，否则清单留空。
2. `@gltf-transform/{core,extensions,functions}` 未安装，且并行 agent 共用 `node_modules`，本轮禁止 `npm install`。
3. 我看不到 WebGL 输出，无法按"截图自审"规则确认写实扫描蕨与风格化画笔植物同框的观感。

## 接入步骤（集成者一条命令）

```bash
export PATH=/opt/homebrew/bin:$PATH
# 完整归一化（需先一次性安装 devDependencies）：
npm i -D @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions   # 可选 sharp
node scripts/normalize-plant-model.mjs fern --keep-nodes --source https://polyhaven.com/a/fern_02 --author "Rob Tuytel, Rico Cilliers"
# 或无依赖仅打包（不减面、不归一化——运行时 PlantModel 会按包围盒归一化）：
node scripts/normalize-plant-model.mjs fern --pack --keep-nodes --source https://polyhaven.com/a/fern_02 --author "Rob Tuytel, Rico Cilliers"
```

脚本会写出 `models/fern.glb` 并打印 `manifest.json` 片段（含 `variants: ["fern_02_b","fern_02_c","fern_02_a","fern_02_d"]`、
`alphaTest: 0.5`、`heightM`、`spreadM`），把片段合并进 `manifest.json` 的 `models` 后 `hasPlantModel("fern")` 即为 true，
`PlantBodies` 会在局部 `<Suspense>` 里渲染 `<PlantModelCluster>`；随后按三机位截图复审，观感不合适就删掉该条目
（模型文件可留，构建不会引用未登记的文件之外的东西——但为了包体，最好一并删除）。

## 尝试过但未获取

- **Quaternius 风格化枫树（Ultimate Stylized Nature / Stylized Nature MegaKit，CC0）**：poly.pizza 的模型接口需要 API key
  （`GET https://api.poly.pizza/v1.1/search/maple` → 401），无浏览器拿不到直链；Quaternius 官网只提供整包 zip（>100 MB），
  超出本轮"每文件 ≤ 3 MB、直链可得"的约束。乔木本轮走程序化配方（模块 B）。
- Poly Haven 其他植物模型（`anthurium_botany_01`、`shrub_03`、`weed_plant_02` 等）同为 CC0 多文件 glTF，
  与 46 种目录的物种身份不匹配，未下载。
