# 阶段 3：骨架乔木（真实树干 / 分枝 + 画笔叶卡）

> 分支从 `stage3/route-c`（342ba31）开出。目标：把 4 种乔木（桂花 / 鸡爪槭 / 紫薇 / 玉兰）、场地既有乔木（`Structures.ExistingTree`）
> 与自定义乔木的程序化"圆柱树干 + 直枝"模型，换成从 CC0 扫描件提取的真实树干 / 分枝骨架；叶卡 / 花卡仍用本项目的画笔，
> 但落在扫描件真实的叶位上。零费用、只用 CC0（Poly Haven）。

## 做法

```
Poly Haven 多文件 glTF ──scripts/extract-tree-skeleton.mjs──▶ src/assets/plants/models/<skeletonId>.glb（≤ 3 MB）
                                                                  ├─ 树干 / 分枝网格（meshopt simplify，diffuse × AO 烘成一张 512² JPEG）
                                                                  └─ leaf_sites（POINTS：POSITION / NORMAL / _SIZE，3000 个叶位）
manifest.json role=skeleton ──▶ TreeSkeleton.skeletonDataFor ──▶ skeletonParts(recipe, profile, specimens, skeleton)
                                                                  ├─ leaf：每株从叶位里取 recipe.leaf.cards 个，卡面朝叶位法线、沿法线外偏 ≤ 0.3 卡
                                                                  ├─ bloom：surface / tips 取外壳叶位，scatter 取全部；布局复用 parts.emitBloom
                                                                  ├─ trunk：kind "model" → 每株一个普通 Mesh（几何 / 材质共享）
                                                                  └─ disc：平面足迹卡（按叶位包围盒）
PlantBodies.RecipeCluster：recipe.skeleton 且清单里有 → <Suspense fallback={程序化}><SkeletonCluster/></Suspense>
```

- **叶位提取**：叶片网格 190 万三角不进包。按索引做并查集连通分量（tree_small_02 → 30,250 片、island_tree_02 → 29,781 片），
  每片取质心 / 面积加权法线 / sqrt(面积)；法线以"质心 − 树轴上不高于冠心的点"定向（冠心以上略朝上，冠心以下朝外不朝下）；
  按 8×8×8 体素分层抽样到 3000 个（桶内外壳优先，各桶轮流取），空间分布均匀。
- **归一化**：底面 y=0、整树高 1 m、x/z 以**树干基部中心**为原点（宽展树的冠层整体偏向一侧，按包围盒中心摆会让树干离株位半米）；
  根节点 extras 记 `realHeightM / realSpreadM / sites / trunkTriangles / branchTriangles / trunkBase`。运行时仍按包围盒重新归一化（幂等）。
- **每株缩放**：y 按目录成株高度；x/z 再乘 clamp(目录冠幅 / 骨架自然冠幅, 0.75, 1.35)——冠幅向目录靠拢，不把枝干拉变形。
- **卡尺寸**：扫描件冠层是"壳"（叶都在枝端），体积比程序化椭球大，叶 / 花卡统一放大 1.3 倍（`SKELETON_CARD_SCALE`），
  1.0 倍时冠顶枝尖裸露、玉兰只剩零星叶。掌状叶（鸡爪槭）法线向上混合 0.55（层叠感），其余 0.18。
- **树干为什么不是 InstancedMesh**：带贴图的实例化 StandardMaterial 会多编译一份 program（默认设计已有 19 个，预算 < 20），
  而带贴图的普通 StandardMaterial 与场地结构共用同一 program；乔木每个设计只有几株，多出的 draw call 可忽略。
  选中株换成提亮一档的材质副本（贴图共享）。
- **加载期间**：`useGLTF` 挂起时 Suspense 显示程序化集群，加载完成后只剩骨架版本（不叠影）；清单里没有的骨架 id 直接退回程序化体型。

## 参数（`npm run extract:skeleton`）

| 骨架 | 来源 | 树干 / 分枝三角 | 叶位 | 贴图 | 产物 |
|---|---|---:|---:|---|---:|
| `tree-upright` | Poly Haven tree_small_02（4.56 m 高、4.29 m 冠幅） | 5,998 + 13,327 | 3,000 / 30,250 | 512² JPEG ×2（trunk 含 AO） | 362 KiB |
| `tree-spreading` | Poly Haven island_tree_02（3.41 m 高、4.21 m 冠幅） | 6,000 + 13,340 | 3,000 / 29,781 | 512² JPEG ×2（trunk 含 AO） | 401 KiB |

配方接线：桂花 / 紫薇 / 玉兰 / `tree:round` / `tree:vase` / `tree:upright` / 类型缺省 → `tree-upright`；鸡爪槭 / `tree:layered` → `tree-spreading`。
既有李子树（`existing-tree`，tree:round）与自定义乔木经 `recipeFor` 自动受益。

## 指标（`npm run shots:skeleton`，见 metrics.md）

| 机位 | draw calls | 三角形 | programs | 实例 |
|---|---:|---:|---:|---:|
| 默认设计（fixtures，含既有李子树 + 自定义鸡爪槭）环绕 | 129 | 120,560 | 19 | 5,081 |
| 默认设计平面 | 102 | 67,829 | —（累计） | 5,136 |
| 样例（4 种乔木 + 自定义乔木 + 李子树）eye | 112 | 239,506 | 18 | 1,473 |

预算 ≤ 300 calls / ≤ 400k 三角 / < 20 programs / ≤ 64 MiB 贴图全部通过；每株骨架约 19.3k 三角（含阴影 ×2 ≈ 38.6k），
默认设计 2 棵、样例 6 棵。`npm run verify:scene` 与 `npm run shots:fidelity` 也在 scratch 库上跑通。

## 截图

| 文件 | 内容 |
|---|---|
| `default-orbit.png` | 默认设计环绕：既有李子树（tree-upright 骨架）与自定义鸡爪槭 |
| `default-eye-plum.png` | 默认设计人眼：李子树真实树干 + 卵形叶卡 |
| `close-maple.png` | 鸡爪槭特写：island_tree_02 的扭曲主干、宽展分层的掌状叶 |
| `close-osmanthus.png` | 桂花特写：密圆冠、革质深绿叶，树皮贴图可辨 |
| `close-crape-myrtle.png` | 紫薇特写：冠顶粉紫色圆锥花序 |
| `close-magnolia.png` | 玉兰特写：直立树形、疏叶 + 白色大杯花 |
| `eye-crape-myrtle.png` | 人眼机位：紫薇与相邻的桂花 / 玉兰 |
| `sample-plan.png` | 平面模式：叶卡俯视色块 + 足迹卡 + 冠幅圆 |

其余机位（每种 eye、自定义乔木特写、整体 eye）在 `dist/verify/tree-skeleton/`（不入库）。

## 已知取舍

- 两份骨架各只有一个形态：同种多株靠确定性 yaw / 0.92–1.08 缩放 / 不同叶位子集区分，近看仍能认出是同一棵树干。
  下一步可以再取 1–2 份 CC0 扫描件（例如 Poly Haven `tree_small_01` / `island_tree_01`）做变体轮换。
- 叶位只在扫描件真实有叶的地方（tree_small_02 从 32% 高度起），所以下部枝条是裸的——这是真实的，但"密圆冠"的桂花下缘比程序化椭球高。
- 冠幅拉伸限制在 0.75–1.35：目录冠幅远小于骨架自然冠幅的自定义乔木（例如 2.2 m 高 / 0.9 m 冠幅）会比目录宽。
- 树皮只保留 diffuse × AO（去掉法线 / 粗糙度贴图），与画笔植物的"风格化但精细"一致；island_tree_02 的树皮本身偏浅灰。
- `parts.test` 的 INSTANCE_BUDGET 仍按每株实例数锁定：骨架路径叶 / 花卡数与程序化相同，trunk 每株 1。
