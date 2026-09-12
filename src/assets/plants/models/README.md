# 打包进构建的植物 .glb（整株模型由 scripts/normalize-plant-model.mjs 产出，乔木骨架由 scripts/extract-tree-skeleton.mjs 产出）

- 每个文件都必须在 `../manifest.json` 的 `models` 里登记（单测会拒绝孤儿文件与缺文件的条目），来源与许可写进 `../CREDITS.md`。
- 单文件 ≤ 3 MB，贴图内嵌，不用 Draco（运行时只有内置 meshopt 解码器）。
- 当前：`fern.glb`（Poly Haven fern_02，CC0，957 KiB，4 个变体，role=model）；
  `tree-upright.glb`（Poly Haven tree_small_02，CC0，362 KiB）与 `tree-spreading.glb`（Poly Haven island_tree_02，CC0，401 KiB）
  是乔木骨架（role=skeleton，由 `scripts/extract-tree-skeleton.mjs` 产出：树干 / 分枝网格 + 3000 个叶位点，叶 / 花卡由画笔贴上）。
