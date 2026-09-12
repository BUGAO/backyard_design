# 阶段 3 · 花叶贴图没有 API key 时的替代路径

阶段 2 的设计（`docs/plans/2026-09-04-stage2/03-plant-fidelity-design.md` §D）把「AI 生成花叶贴图」压在
Gemini / OpenAI 的图片接口上，本机没有 key 就一步也走不动。阶段 3 把问题拆开：**贴图怎么进场景**与**贴图从哪来**
是两件事。前者做成一个不需要 key 的固定接缝，后者给出四条零费用来源，任何一条产出的 PNG 都能直接落地。

## 1. 接缝：贴图覆盖目录（已实现）

`src/assets/plants/textures/<painterKey>.png` 存在 → `foliage.js` 在构建期用 `import.meta.glob` 收集，运行时该画笔的
卡先用程序化画笔画出占位，PNG 解码完成后画进同一张 `CanvasTexture`（`needsUpdate`），材质 / 深度材质 / 风摆 / LOD
全部不变。`<painterKey>.tint.png` 表示图是中性色（或白底花），按植物组的选色做乘法染色（alpha 保留）。

- 画笔键 = 配方里的 `leaf.painter` / `bloom.painter`（`scene/plants/painters/index.js` 的 `PAINTERS`），共 60 个；
  覆盖一个键即覆盖所有用它的物种（`mophead` = 所有绣球花球）。
- 目录默认为空、零开销；删掉文件即回到程序化画笔，不需要改代码（同「模型替换必须删旧模型」的原则：覆盖是替换，不是叠加）。
- 构图约定与画笔一致：正方形、透明背景、居中留 5% 边距；花卡"单朵 / 一小簇正面"，叶卡"一小丛带枝的叶片"。

## 2. 来源：四条零费用路径

| 路径 | 需要什么 | 质量 / 可控性 | 现状 |
|---|---|---|---|
| **A. 无 key 在线生成**（`scripts/gen-plant-textures.mjs --provider pollinations`） | 联网 | Flux 模型，风格稳定但构图偶尔跑偏（"mophead" 会生成蘑菇头发型——提示词已改成描述性英文）；右下角有站点角标，脚本裁掉；白底其实是 200–235 的暖灰，脚本按边框参考色抠图 | 已实现并实测：本机可用，3 个键 ~20 s / 张 |
| **B. 本地生成**（Apple Silicon：`mflux` / `diffusers` + MPS 跑 Flux-schnell 或 SDXL） | 一次性下载 6–12 GB 权重，每张 20–60 s | 与 A 同源模型，可反复迭代、不依赖网络；透明背景仍靠抠图 | 未接：产物同样放进覆盖目录即可，`--from <图片>` 做抠图 |
| **C. 网页版 AI 手动出图**（Gemini / ChatGPT / 即梦等免费额度） | 浏览器 | 质量最高、能对话式修图；一次一张，46 种 × 2 张要手动 | `--from <图片>` 抠图 → 覆盖目录 |
| **D. CC0 照片 / 扫描件**（Poly Haven 的植物模型自带叶片贴图、Wikimedia CC0 图） | 联网下载 | 真实但风格与画笔植物脱节；需要 alpha（Poly Haven 有 alpha 图） | 蕨类已走这条路（`models/fern.glb`）；叶卡可用 `--from` 抠图 |

有 key 时 `--provider openai`（gpt-image-1，直接要透明背景，不用抠图）/ `--provider gemini` 同一条命令；脚本只从
环境变量 `OPENAI_API_KEY` / `GEMINI_API_KEY` 取，从不读写 key 文件（用户自己 `export`）。

## 3. 实测（2026-09-11，路径 A）

```bash
export PATH=/opt/homebrew/bin:$PATH
node scripts/gen-plant-textures.mjs --list                         # 60 个画笔键与默认提示词
node scripts/gen-plant-textures.mjs peony-bomb mophead palmate     # 生成到 src/assets/plants/textures/
node scripts/gen-plant-textures.mjs mophead --seed 12 --tolerance 48   # 构图不满意换种子；抠图漏白加容差
node scripts/gen-plant-textures.mjs cup-large --from ~/Downloads/magnolia.png --tint   # 网页版出图 → 抠图 → 按选色染
```

- 第一版按"纯白 ≥ 232"抠图三张全失败（背景占比 0%）：生成图的底是 (200, 195, 189) 一类的暖灰。改成边框中位色做参考、
  容差 40、低饱和 + 亮度 ≥ 150 三重判定后正常；白色花瓣（玉兰 / 白绣球）在图内部、不与边界连通，洪泛填充不会抠掉。
- 提示词里不能出现画笔键的行话：`mophead` → 生成了一个戴花的短发女孩。`SUBJECTS` 表现在是纯描述性英文。
- 结果见 `docs/plans/2026-09-11-stage3/textures/`（若有）。生成物**默认不入库**：是否采用由用户看图决定；采用时在
  `src/assets/plants/CREDITS.md` 记来源（Pollinations / Flux 输出可商用，但仍要记录）。

## 4. 建议

短期用 **A**（无 key、一条命令）把 20 个最显眼的花卡换掉（绣球 / 月季 / 芍药 / 玉兰 / 紫薇 / 铁线莲 / 鸢尾 / 郁金香 / 大花葱…），
叶卡保留程序化（叶簇的风格一致性比单张精细度更重要，AI 出的叶片容易与其它物种脱节）。等有 key 或本地跑通 B 时再批量
替换，接缝不变。若要"按物种"而不是"按画笔"覆盖（同一 `ovate` 画笔给紫薇和绣线菊不同的图），只需给覆盖表加一层
`<species>@<painterKey>.png` 键并让 `textureKey` 在有覆盖时带物种（`painter.bySpecies` 已有同样机制），约 20 行。
