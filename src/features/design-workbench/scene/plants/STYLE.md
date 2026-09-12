# 植物风格指南（B0 定稿；B1–B4 的画笔与配方必须对照）

目标观感：**风格化但精细**——一眼能认出物种（绣球是球形花序、薰衣草是灰绿细穗、鸡爪槭是分层掌状叶），
但不是照片：形状概括、颜色干净、明暗烘焙在贴图里，远看成团、近看有叶脉与花瓣。零资产、离线、程序化。

## 1. 架构回顾（不要绕开）

`recipe → parts → 每个部件一个 InstancedMesh（按物种组）`

- `recipes/<组>.js`：物种配方（体型模板 × 叶画笔 × 花画笔 × 颜色 × 密度）。
- `painters/<组>.js`：画笔按传入的 `size`（默认 256px，大卡画笔 512px）画进带 alpha 的 canvas；`painters/common.js` 是公共工具。
- `parts.js`：体型模板（SILHOUETTES）把配方变成实例列表；纯函数、确定性。
- `foliage.js`：贴图 / 材质缓存；`InstancedCards.jsx`：一个部件一个 InstancedMesh；`wind.js`：风摆 + 法线弯曲
  （弯曲在片元阶段、双面材质的 faceDirection 翻转之后做，正反面同向朝外——别搬回顶点阶段，背面卡会发黑）。
- `PlantBodies.jsx`：`<PlantBodies profile specimens color selectedIndex foliageVisible plan />`，一个组渲染一次。

B1–B4 只改自己的 `recipes/<组>.js` 与 `painters/<组>.js`；需要新的体型模板或布局请在报告里提出，不要私自改 `parts.js`。

## 2. 画笔约定

签名：`painter(ctx, size, { color, species, seed, random }) => void`

- 只碰 `ctx`：不读 `document` / `window` / `Math.random`；随机数全部来自 `random`（`createRandom(seed)`），
  同样的输入必须画出同样的像素（painters.test 用记录型 ctx 锁定确定性）。
- 画满 `size` px 的正方形卡（默认 256、标了 `textureSize` 的画笔 512）；卡在场景里等比缩放成配方 `size` 米的正方形，**不要假设会被拉伸**。
  叶簇卡把叶子画到边缘附近（留 ≤ 6% 边距），花穗卡把穗画在中央竖条上（周围是透明，alpha 裁剪不显示）。
- 锚点：`anchor: "base"` 的卡以底边中点为基点（叶片 / 花穗从基点长出），画时把根部放在画布底部中央；
  `anchor: "center"`（默认）以卡心为原点，构图居中。
- alpha 裁剪阈值 0.4：形状用不透明填充，边缘可以叠一圈 0.5–0.7 透明度的同色描边做柔化，不要用大面积半透明。
- **烘焙明暗**：每张卡画完后调用 `bakeShade`（纵向：底暗顶亮）或 `bakeRadial`（径向：左上高光、外围压暗）。
  这是"精细感"的主要来源——实时光照只给整体明暗，叶片间的层次靠贴图。
- 叶：`drawLeaf` 带基暗尖亮渐变 + 主脉 / 侧脉（浅色半透明）+ 深色细描边；有光泽的叶（山茶 / 桂花 / 黄杨）用 `gloss`。
- 花：`drawPetal` / `drawFloret`；花心用互补或更亮的颜色；重瓣用由外向内三圈收拢；穗状用由下而上收窄的轮生小花。
- 一张卡是"一簇"不是"一片"：叶簇 3–9 片、花团 20–70 朵、草叶 15–30 根。远看密度靠实例数量，近看层次靠卡内数量。
- `painter.bySpecies = true` 时贴图按物种分别缓存（例如同一 `cone-daisy` 画笔按物种换花心色），否则同画笔同色只有一张贴图。
- 贴图边长默认 256px（特写机位下一张 0.3 m 的卡只占约 150px，256 已够 1:1）；只有画大卡（草叶丛 / 剑叶 / 掌状叶 / 大杯花）或细构图
  （绣球花球、重瓣花）的画笔标 `painter.textureSize = 512`，且 512 的画笔总数 ≤ 20——46 种同场时贴图总量才落在 64 MiB 预算内。
  画笔按传入的 `size` 作画，不要写死像素数。

## 3. 颜色规则

- 组的选色（用户在面板里挑的颜色）只染 `colorTarget` 指向的部件：开花植物是 `bloom`，观叶植物（鸡爪槭 / 矾根 / 常绿 / 观赏草）是 `leaf`。
  其余部件用配方里写死的颜色，请从下表取值，保持整园色调统一：

| 用途 | 色值 |
|---|---|
| 中性叶绿（默认） | `#4f7344` |
| 深绿（常绿 / 山茶 / 桂花） | `#2f5233` `#31543a` |
| 亮绿（春季新叶 / 绣线菊） | `#5a8a48` `#6b9455` |
| 灰绿（薰衣草 / 猫薄荷 / 石竹） | `#8a9a80` `#7f9478` `#7f9a86` |
| 茎绿 | `#5f7a45`；灰绿茎 `#8b9a7c`；草秆 `#a89a6a` |
| 树皮 | `#5b3a26`（默认）`#4a3b33`（槭）`#a58a6d`（紫薇）`#6d6258`（玉兰） |
| 花架木色 | `#8a6f4d` |

- 画笔里的明暗抖动范围：叶 `shade 0.85–1.12`，花 `0.8–1.1`；不要把颜色推到发黑或发白。
- 白花（栀子 / 木绣球 / 大滨菊）选色很浅时，花心与描边要用 `shade(color, 0.6)` 之类的相对暗色，避免糊成一片。
- 平面模式：足迹卡用叶色（`canopy-top` 画笔），冠幅圆用组色——两者可以不同，这是刻意的。

## 4. 密度预算（每株实例数，parts.test 锁定 INSTANCE_BUDGET）

| 类型 | 叶卡 | 花 / 果 | 茎 / 干 | 上限 |
|---|---|---|---|---|
| 乔木 | 180–260 | ≤ 24 朵 × 布局卡数 | 树干 1 | 460 |
| 灌木 | 70–130 | 5–18 朵 × 布局卡数 | 5–8 茎 | 320 |
| 藤本 | 90–110 | 8–18 朵 | 花架 4 | 300 |
| 宿根 | 14–44 | 2–24 朵 | ≤ 24 茎 | 200 |
| 观赏草 | 24–36 | 5–10 穗 | 5–10 秆 | 160 |
| 球根 | 5–9 | 1–4 朵 | 1–3 茎 | 90 |
| 地被 | 18–40 | 5–16 朵 | ≤ 8 茎 | 160 |

布局卡数：`cross` 2、`cross3` 3、`facing` 1、`facing2` 2、`flat` 1。每张卡 2 个三角形，每株树干 ≈ 250 个三角形。
默认设计（约 50 株）全部部件 ≈ 5k 实例、≈ 15k 三角形、每组 ≤ 5 个 draw call（×2 含阴影）。

## 5. 配方字段

```js
hydrangea: {
  silhouette: "shrub-mound",                                    // parts.SILHOUETTES 的键
  leaf:  { painter: "broad-serrate", color: "#4f7344", cards: 110, size: 0.24, anchor: "center" },
  bloom: { painter: "mophead", color: "selection", count: [6, 10], size: 0.2,
           placement: "surface", layout: "cross3", anchor: "center", minY: 0.15 },
  stem:  { kind: "twiggy", color: "#6b5a3e" },                  // twiggy | canes | stems{count,radius,height} | trunk | frame
  colorTarget: "bloom",                                         // 组选色染哪部分
  plan: { disc: true }, wind: 0.02, lod: { farCards: 0.4 }
}
```

- `size` 是目录尺寸下的卡边长（米）；体型模板会按株的实际尺寸做 0.6–1.8 倍的缓和缩放（自定义植物）。
- `placement`：`surface` 花在冠层上半表面；`tips` 花在茎顶（需要 `stem.kind: "stems"`，数量取 `stem.count`）；`scatter` 花散在冠层体内。
- `layout`：`cross` 两张竖卡交叉（穗、球）；`cross3` 再加一张顶卡（绣球球）；`facing` 一张朝外（月季 / 喇叭）；`facing2` 两张成 110° 夹角；`flat` 一张朝上（菊、平顶伞）。
- 体型模板一览：`shrub-mound / shrub-mound-low / shrub-upright / shrub-ovoid / shrub-arching / shrub-cane / dome / mound / mat /
  tree-shrub / tree-round / tree-round-dense / tree-layered / tree-vase / tree-upright / obelisk /
  clump / daisy-stems / spike-clump / fan / fountain / fountain-tall / fountain-low / rosette / bulb-stem`。
- 无 `form` 的物种按设计表指定体型（rose→shrub-upright、evergreen→shrub-ovoid、lilac→tree-shrub、maple→tree-layered…）。
- 自定义植物：`custom-<目录id>` 直接复用目录配方，其余按 `type:form` → `type` 兜底（`FORM_DEFAULTS` / `TYPE_DEFAULTS`）。

## 6. 画笔键归属（跨组共用的键归第一个需要它的组）

| 组 | 键 |
|---|---|
| shrubs（B1） | broad-serrate ★, mophead ★, pinnate-glossy, tiny-glossy, glossy-ovate, small-ovate, heart, ovate, pinnate-red, rose-layered, funnel-mass, panicle, tubular-cluster, corymb-flat, berry-cluster |
| trees-climbers-groundcover（B2） | palmate ★, canopy-top ★（B0 保留，勿改）, sparse-ovate, tiny, axillary-dots, cup-large, star-flat, tubular-pair, button-mass |
| perennials（B3） | linear-grey ★, spike-lavender ★, lobed-peony, peony-bomb, spike, sword, iris-flower, strap, trumpet, broad-ribbed, pinnate, plume, lobed-round, frond, lanceolate, cone-daisy, panicle-dome, lobed, fleshy-round, umbel-flat, linear, button |
| grasses-bulbs（B4） | blade, fine-blade, bottlebrush-plume, silver-plume, cup-tulip, narcissus-corona, allium-sphere, trumpet-recurved |

★ = B0 已完成的样例，作为观感基准；其余目前是 `leafClusterPainter` / `bloomPainter` 的占位，替换时保持键名与签名。
需要别组的键（例如球根用 `sword`）直接引用，不要复制一份改名。

## 7. 测试清单（提交前逐项过）

1. `npm test`：`recipes.test`（46 个目录 id 都能解析、画笔键都存在且跨组唯一、每种 type 的自定义植物能解析）、
   `parts.test`（确定性、实例数在预算内、足迹卡每株一张、世界变换正确）、`painters.test`（每个画笔在记录型 ctx 上可运行、确定性、有绘制）、
   `wind.test`、`foliage.test` 全绿；不删不改既有测试。
2. `npm run build` 通过。
3. 集成方截图三机位（eye / close / plan）复审：特写不看标签能认出物种；平面模式每株有色块足迹；无叠影
   （`window.__garden.stats().instances` 与配方预算一致）。`npm run shots:species`（scripts/species-gallery.mjs，需 scratch 库上的
   API + dev 服务）把 46 种各一株排成画廊，逐种特写 + 联络表 + 平面足迹采样 + 默认设计预算写到 dist/verify/species/。
   注意体型模板会按目录尺寸缩放卡（灌木 RX/0.6、乔木 RX/1.2、丛生 高/0.6…）：冠幅大的物种把 `size` 写小、冠幅小的写大，
   以截图里的实际观感为准。足迹卡只在平面模式显示（环绕视角下它是穿过冠层的一条深色带）。
4. 预算：`stats()` 的 programs < 20、textures.bytes ≤ 64 MiB；默认设计 draw call ≤ 300。
5. 造型体不挂指针事件；命中代理、拖拽路径、aria-label 不动。

## 8. 骨架乔木（阶段 3）

乔木配方可以带 `skeleton: "<id>"`（`src/assets/plants/manifest.json` 里 `role: "skeleton"` 的条目）：树干 / 分枝用 CC0 扫描件的真实网格，
叶卡 / 花卡仍由本组画笔画，但落在扫描件真实的叶位上。当前两份骨架：`tree-upright`（Poly Haven tree_small_02：桂花 / 紫薇 / 玉兰 /
`tree:round` / `tree:vase` / `tree:upright` / 类型缺省，场地既有乔木与自定义乔木也走这条）与 `tree-spreading`（island_tree_02：鸡爪槭 / `tree:layered`）。

- **管线**：`scripts/extract-tree-skeleton.mjs`（减面 + diffuse × AO 烘焙 + 叶片连通分量 → 3000 个叶位 → 归一化 → meshopt）→ `.glb`
  → `TreeSkeleton.skeletonDataFor`（按 gltf 场景缓存的几何 / 材质 / 叶位）→ `skeletonParts.js`（纯函数，与 `groupParts` 同形状）
  → `PlantBodies.SkeletonCluster`。`silhouette` 必须保留：骨架加载期间与清单里没有这个 id 时退回程序化体型（不叠影）。
- **配方字段照旧**：`leaf.cards` / `leaf.size` / `bloom.*` / `colorTarget` / `plan.disc` / `wind` / `lod` 语义不变；`bloom.placement`
  `surface` / `tips` 取外壳叶位（每个高度带里到树轴径向距离前 40%），`scatter` 取全部叶位；`minY` 仍是相对冠层高度带。
  `stem.kind: "trunk"` 的颜色在骨架路径下不生效（树皮来自扫描贴图），但仍是程序化 fallback 的树干色，不要删。
- **卡尺寸**：骨架路径把叶 / 花卡统一放大 1.3 倍（`SKELETON_CARD_SCALE`，扫描冠层是"壳"），所以给乔木改 `leaf.size` 时两条路径都要看。
  掌状叶（`palmate`）法线向上混合 0.55，其余 0.18；卡沿法线外偏 0–0.3 × 卡尺寸"穿"在枝上。
- **缩放**：y 按目录成株高度，x/z 再乘 clamp(目录冠幅 / 骨架自然冠幅, 0.75, 1.35)；目录冠幅远小于骨架自然冠幅的物种会比目录宽。
- **预算**：每株骨架 ≈ 19.3k 三角（阴影 ×2），树干 / 分枝按株各一个普通 Mesh（不是 InstancedMesh：带贴图的实例化材质会多一份 program，
  预算 < 20），实例数与程序化相同（`INSTANCE_BUDGET` 不变）。新增骨架：`npm run extract:skeleton -- <id> <input.gltf> …`，登记进
  `manifest.json`（`role: "skeleton"`）与 `CREDITS.md`，然后 `npm run shots:skeleton` 自审（docs/plans/2026-09-11-stage3/tree-skeleton/）。
