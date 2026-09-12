# 植物 glTF 资产来源与许可

本目录（`src/assets/plants/`）里的一切第三方资产都必须登记在这里：来源 URL、作者、许可证、下载日期、
落地状态。只接受 CC0 / CC-BY（CC-BY 必须署名，写进 `manifest.json` 的 `author`）；NC / ND 一律不收。
运行时不会请求任何外部 URL——所有模型都随构建打包（`models/*.glb` → `import.meta.glob` 的 `?url`），
drei `useGLTF` 只用内置 meshopt 解码器（不装 Draco，不拉 CDN）。

> `incoming/fern_02/` 里的原始 Poly Haven 源文件（.gltf / .bin / 三张 jpg，约 1.15 MB）是**刻意入库的来源凭证**：
> 只有 `models/fern.glb` 参与打包（vite 只打包 `manifest.json` 登记的文件），源文件用于复核校验和与重新归一化，不进 bundle。
> 打包体积：主 chunk 约 1.62 MB（gzip 470 KB）+ 按需加载的 fern.glb 980 KB、tree-upright.glb 371 KB、tree-spreading.glb 411 KB；新增资产前先对照这个基线。

## 已打包（`manifest.json` 登记，`hasPlantModel(id) === true`）

| 物种 id | 资产 | 来源 | 作者 | 许可 | 打包文件 | 下载日期 |
|---|---|---|---|---|---|---|
| `fern`（观赏蕨） | Poly Haven **Fern 02**（四丛真实扫描蕨，6,232 面） | https://polyhaven.com/a/fern_02 （API：https://api.polyhaven.com/files/fern_02） | Rob Tuytel（扫描）、Rico Cilliers（建模） | **CC0 1.0**（Poly Haven 全站 CC0） | `models/fern.glb`（957 KiB：几何 172 KiB + 一张 1024² RGBA 底色贴图 782 KiB） | 2026-09-04 / 2026-09-05 |

### fern：用了哪些原始文件（md5 均与 API 清单核对一致）

| 文件 | URL | 大小 | md5 | 用途 |
|---|---|---|---|---|
| `fern_02_1k.gltf` | https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/fern_02/fern_02_1k.gltf | 6.9 KB | cf276874d37bfb73c299504a6b355b77 | 场景 / 材质 / 网格定义（已入库 `incoming/fern_02/`） |
| `fern_02.bin` | https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/fern_02/fern_02.bin | 176 KB | c061e9255f7d36ae9ce0e92ef3e100b2 | 顶点 / 索引（已入库） |
| `fern_02_diff_1k.png` | https://dl.polyhaven.org/file/ph-assets/Models/png/1k/fern_02/fern_02_diff_1k.png | 1.99 MB | 49925bd8393b4a7c93380ab7474764ab | 底色（16 位 RGB，未入库，烘焙输入） |
| `fern_02_alpha_1k.png` | https://dl.polyhaven.org/file/ph-assets/Models/png/1k/fern_02/fern_02_alpha_1k.png | 115 KB | 1421e5e36946c23a7ddcc907de89025c | 叶片透明度（16 位灰度，未入库，烘焙输入） |
| `fern_02_ao_1k.png` | https://dl.polyhaven.org/file/ph-assets/Models/png/1k/fern_02/fern_02_ao_1k.png | 931 KB | 4d9b5242ab23f6b8571d2d5a9bd25e26 | AO（16 位灰度，未入库，烘进底色） |
| `textures/fern_02_{diff,nor_gl,arm}_1k.jpg` | https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/fern_02/… | 316 / 367 / 280 KB | 82c18a6c… / 43aed63d… / 1bbb2b22… | 官方 glTF 引用的 JPEG（已入库，**打包时未使用**，见下） |

结构：4 个根节点 `fern_02_a` / `fern_02_b` / `fern_02_c` / `fern_02_d`（各一丛，真实高度 0.21–0.43 m，冠幅 0.59–0.99 m），
共用一个材质 `fern_02`（`alphaMode: MASK`，`alphaCutoff 0.5`，双面）。清单用 `variants` 轮换：第 i 株用第 i % 4 丛。

### 为什么不直接打包官方 glTF

官方 1k glTF 的底色贴图是 **JPEG**（`fern_02_diff_1k.jpg`），JPEG 没有 alpha 通道，而叶片是靠 `alphaMode: MASK`
抠形的平面卡——直接打包会把每片蕨叶渲成不透明的绿色长方形。Poly Haven 另提供 PNG 的 Diffuse / Alpha / AO，
于是用仓库自己的无依赖脚本烘一张 RGBA 底色（RGB = 漫反射 × AO，A = alpha 图），再只保留底色贴图打包：

```bash
export PATH=/opt/homebrew/bin:$PATH
# 1. 下载三张 PNG（上表 URL）到任意目录 $SRC，核对 md5
# 2. 烘焙：RGB = diffuse × (1 − 0.6 + 0.6 × AO)，A = alpha，边缘外扩 4 圈，1024²（pngjs，已是 devDependency）
node scripts/bake-plant-texture.mjs --diffuse $SRC/fern_02_diff_1k.png --alpha $SRC/fern_02_alpha_1k.png \
     --ao $SRC/fern_02_ao_1k.png --out $SRC/fern_baked_1024.png
# 3. 打包（无依赖）：去掉法线 / ARM 贴图，用烘好的 RGBA 替换底色，每个根节点一个变体，打印 manifest 片段
node scripts/normalize-plant-model.mjs fern --pack --keep-nodes --strip-maps --base-color $SRC/fern_baked_1024.png \
     --source https://polyhaven.com/a/fern_02 --author "Rob Tuytel, Rico Cilliers"
```

去掉法线 / 金属粗糙贴图是刻意的：本轮风格是「风格化但精细」（计划裁决 9），画笔植物都是烘焙明暗的叶卡，
扫描件的法线细节与 PBR 粗糙度只会让蕨类显得"更照片"而与同框植物脱节；只留底色 + AO 烘焙更接近画笔植物的观感，
也把包体从 1.15 MB（三张 JPEG）压到 957 KiB（一张 RGBA PNG），GPU 端只占一个贴图单元（约 5.3 MiB 含 mipmap）。

未做的事（`@gltf-transform` 未安装，本轮禁止 `npm install`）：没有 meshopt 压缩、没有减面、几何没有离线归一化。
运行时 `PlantModel` 总是按包围盒归一化（底面中心到原点、按成株高度缩放），所以观感与离线归一化一致；
6,232 面 / 4 丛本来就很低，减面收益不大。装好依赖后可用不带 `--pack` 的完整路径重新产出（会小 30–50%）。

### 怎么关掉 / 复审

- `hasPlantModel("fern")` 由 `manifest.json` 决定：删掉 `models.fern` 这一条（并删除 `models/fern.glb`），
  蕨类立即退回程序化配方；不需要改任何代码。
- 集成阶段请按三机位（eye / close / plan）截图复审：本 agent 在 worktree 里看不到 WebGL 输出，只验证了
  贴图烘焙结果（叶片抠形正确、无黑边）与 three-stdlib `GLTFLoader` 能解析出 4 个变体、材质 `alphaTest 0.5` 双面。
- 已知取舍：清单 `fit: "height"`，每株按目录成株高度 0.6 m 缩放，扫描蕨偏宽（高:宽 ≈ 1:2.3），冠幅约 1.4 m，
  0.5 m 株距下会连成一片（蕨类地被的常态）；若嫌拥挤，把清单改成 `"fit": "spread"` 即按成株冠幅 0.6 m 缩放。

## 乔木骨架（`manifest.json` 里 `role: "skeleton"`，`resolveSkeleton(id)`；阶段 3）

骨架不是整株模型：只打包扫描件的**树干 + 分枝网格**（减面后 ≈ 19.3k 三角、diffuse × AO 烘成一张 512² JPEG）和
**3000 个叶位点**（`leaf_sites`，POINTS：位置 / 朝外法线 / 尺寸），叶 / 花仍由本项目的画笔卡按配方贴在叶位上（`skeletonParts.js`）。
由 `scripts/extract-tree-skeleton.mjs` 产出，配方通过 `skeleton: "<id>"` 引用（4 种乔木 + `tree:*` 兜底 + 场地既有乔木 + 自定义乔木）。

| 骨架 id | 资产 | 来源 | 作者 | 许可 | 打包文件 | 下载日期 |
|---|---|---|---|---|---|---|
| `tree-upright`（直立小乔木：桂花 / 紫薇 / 玉兰 / tree:round / vase / upright / 既有乔木 / 自定义乔木） | Poly Haven **Tree Small 02**（4.56 m 高、4.29 m 冠幅） | https://polyhaven.com/a/tree_small_02 （API：https://api.polyhaven.com/files/tree_small_02） | Rico Cilliers | **CC0 1.0** | `models/tree-upright.glb`（362 KiB：树干 5,998 + 分枝 13,327 三角、3,000 叶位、两张 512² JPEG） | 2026-09-11 |
| `tree-spreading`（宽展分层：鸡爪槭 / tree:layered） | Poly Haven **Island Tree 02**（3.41 m 高、4.21 m 冠幅） | https://polyhaven.com/a/island_tree_02 （API：https://api.polyhaven.com/files/island_tree_02） | Rob Tuytel（扫描）、Rico Cilliers（清理） | **CC0 1.0** | `models/tree-spreading.glb`（401 KiB：树干 6,000 + 分枝 13,340 三角、3,000 叶位、两张 512² JPEG） | 2026-09-11 |

### 用了哪些原始文件（未入库：.bin 各 40–95 MB，超出"每文件 ≤ 3 MB"的入库约束；md5 供复核）

| 文件 | URL | 大小 | md5 | 用途 |
|---|---|---|---|---|
| `tree_small_02_1k.gltf` | https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/tree_small_02/tree_small_02_1k.gltf | 9.1 KB | 63f42b19687332f7b3a5c8b531734d8e | 场景 / 材质 / 网格定义（材质 `tree_small_02_trunk` / `_branches` / `_leaves`） |
| `tree_small_02.bin` | https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/tree_small_02/tree_small_02.bin | 95.1 MB | 7a7019a87e6fe0d7475c0fa2e08d8962 | 顶点 / 索引（树干 28,293、分枝 94,814、叶 1,939,380 三角） |
| `textures/tree_small_02_diff_1k.jpg` | https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/tree_small_02/textures/tree_small_02_diff_1k.jpg | 843 KB | a7287a3f4e7f0d4577cb949b245f5b14 | 树干底色（烘焙输入） |
| `textures/tree_small_02_ao_1k.jpg` | https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/tree_small_02/textures/tree_small_02_ao_1k.jpg | 642 KB | 260a2e46aeab85d0a26eec390ad5cf70 | 树干 AO（烘进底色） |
| `textures/tree_small_02_branch_diff_1k.jpg` | https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/tree_small_02/textures/tree_small_02_branch_diff_1k.jpg | 439 KB | 88b531469f5dba2fc44ca85df3776e7c | 分枝底色（平铺，KHR_texture_transform 烘进 UV） |
| `island_tree_02_1k.gltf` | https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/island_tree_02/island_tree_02_1k.gltf | 8.5 KB | 825057164e987894cbfc6c462977fa71 | 场景 / 材质 / 网格定义（材质 `island_tree_02` = 树干、`_branches`、`_leaves`） |
| `island_tree_02.bin` | https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/island_tree_02/island_tree_02.bin | 40.7 MB | 7fa9d6ee752b670cabb65053a5c6395b | 顶点 / 索引（树干 27,298、分枝 330,171、叶 714,744 三角） |
| `textures/island_tree_02_diff_1k.jpg` | https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/island_tree_02/textures/island_tree_02_diff_1k.jpg | 721 KB | b7435527d9628527ce47d89fc1468e9a | 树干底色（烘焙输入） |
| `textures/island_tree_02_ao_1k.jpg` | https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/island_tree_02/textures/island_tree_02_ao_1k.jpg | 602 KB | 6a11fd8294b23314194c451e434ed684 | 树干 AO（烘进底色） |
| `textures/island_tree_02_branches_diff_1k.jpg` | https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/island_tree_02/textures/island_tree_02_branches_diff_1k.jpg | 516 KB | 7792907fe2b2b748c129a2384192a579 | 分枝底色（平铺） |

glTF 引用的其它贴图（法线 / arm / 叶片 diff）**没有下载**：脚本读入前先把所有 image / texture 引用从 JSON 里剥掉，只把 .bin 喂给 `NodeIO.readJSON`，
底色贴图按材质里登记的 uri 自己用 sharp 读，所以缺少这些文件不影响处理。

### 处理命令

```bash
export PATH=/opt/homebrew/bin:$PATH
# $SRC 是下载目录（tree_small_02/、island_tree_02/ 各含 .gltf + .bin + textures/ 三张 jpg）
npm run extract:skeleton -- tree-upright $SRC/tree_small_02/tree_small_02_1k.gltf \
  --trunk-material tree_small_02_trunk --branch-material tree_small_02_branches --leaf-material tree_small_02_leaves \
  --source https://polyhaven.com/a/tree_small_02 --author "Rico Cilliers"
npm run extract:skeleton -- tree-spreading $SRC/island_tree_02/island_tree_02_1k.gltf \
  --trunk-material island_tree_02 --branch-material island_tree_02_branches --leaf-material island_tree_02_leaves \
  --source https://polyhaven.com/a/island_tree_02 --author "Rob Tuytel, Rico Cilliers"
# 默认参数：--trunk-tris 6000 --branch-tris 14000 --sites 3000 --texture 512；脚本打印 manifest.json 片段
```

### 为什么只取叶位、不用原始叶片几何

- 两份扫描件的叶片各有 190 万 / 71 万三角（占文件 90% 以上），即便减面到 5% 也远超"默认设计 ≤ 400k 三角"的预算；
  而且扫描叶片是照片贴图 + alpha 混合，与画笔植物同框会"更照片"而脱节（计划裁决 9：风格化但精细）。
- 叶片的**位置与朝向**才是扫描件里最有价值的信息（叶都长在真实的枝端）：按连通分量提取每片叶的质心 / 法线 / 尺寸
  （tree_small_02 30,250 片、island_tree_02 29,781 片），分层抽样到 3000 个点只占 36 KB，画笔叶卡落在这些点上就能还原冠形。
- 树皮同样只保留 diffuse × AO（去掉法线 / 粗糙度），与 fern 的处理一致。

### 怎么关掉 / 复审

- 把配方里的 `skeleton` 字段删掉（或清单里删掉这条 + 删 .glb），该物种立即退回程序化体型；不需要改任何代码。
- 观感自审：`npm run shots:skeleton`（docs/plans/2026-09-11-stage3/tree-skeleton/）。

## 尝试过但未获取

- **Quaternius 风格化枫树（Ultimate Stylized Nature / Stylized Nature MegaKit，CC0）**：poly.pizza 的模型接口需要 API key
  （`GET https://api.poly.pizza/v1.1/search/maple` → 401），无浏览器拿不到直链；Quaternius 官网只提供整包 zip（>100 MB），
  超出本轮"每文件 ≤ 3 MB、直链可得"的约束。乔木本轮走程序化配方（模块 B）。
- Poly Haven 其他植物模型（`anthurium_botany_01`、`shrub_03`、`weed_plant_02` 等）同为 CC0 多文件 glTF，
  与 46 种目录的物种身份不匹配，未下载。
