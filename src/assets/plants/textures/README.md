# 花叶贴图覆盖目录

把 PNG 放进这里就能替换对应画笔的程序化贴图，不用改代码（`foliage.js` 用 `import.meta.glob` 在构建期收集）：

| 文件名 | 作用 |
|---|---|
| `<painterKey>.png` | 原样替换该画笔的卡贴图（例：`peony-bomb.png` 替换芍药花、`palmate.png` 替换掌状叶簇） |
| `<painterKey>.tint.png` | 图是中性色 / 白底花时用：按植物组的选色做乘法染色，alpha 不变 |

要求：正方形 RGBA PNG（建议 512×512，透明背景），画面居中、留 5% 边距；花卡以"单朵 / 一小簇正面"为宜，
叶卡以"一小丛叶片（含枝）"为宜，与 `scene/plants/STYLE.md` 的画笔构图一致。画笔键见
`scene/plants/painters/index.js`（`PAINTERS` 的键）。

生成 / 抠图脚本：`node scripts/gen-plant-textures.mjs --help`（无 key 的 Pollinations、有 key 的 OpenAI / Gemini、
或 `--from <图片>` 只做白底抠图）。本目录默认为空；生成物是否入库由你决定（AI 生成图请在 CREDITS.md 记来源与许可）。
