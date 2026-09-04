# 植物模型保真度升级 —— 设计 + 探索协议

> 规划 agent 产出，2026-09-04。实现时以 `00-plan.md` 的裁决为准（风格化精细、零费用、不做后处理、无 `?fidelity=` 开关矩阵，删旧模型）。路径约定：`W/` = `src/features/design-workbench/`，`R/` = 仓库根。

## 0. 结论先行

1. **"抽象"的根因有三层**：(a) 光照/地面是平涂色（无环境光、无地面纹理、阴影平且被裁）；(b) 植物是"几何原型 + 256px 程序贴图"，同一物种只有颜色差异；(c) 每株由几十到上百个独立 mesh 组成，无法再加密度。实测默认设计 **3283 次 draw call / 51,938 三角形**（环绕视角；平面 2019 次）——draw call 已经是集成显卡的瓶颈，所以 **实例化不是"美化"而是前提**。
2. **资产调研结论**：CC0/CC-BY 里能按"物种身份"匹配 46 种目录的模型极少（有身份的低模只有绣球、月季、鸡爪槭、玉簪、郁金香约 5 种，且是 CC-BY）；风格化包只有"树/灌木/花"泛型。**至少 33/46 种没有可用的免费物种模型 → 程序化配方（B）必须是基座，glTF（C）只用于乔木与实验。**
3. **删除承诺**（记忆规则）：B 完成后 `forms.jsx` 的 16 个造型器、`FoliageCards.jsx`、`GardenPlant.jsx` 分派器与 256px painter 全部删除。

## 1. 已核实事实（node_modules / 运行时）

| 事实 | 出处 |
|---|---|
| three 0.185.0 / drei 10.7.7 / fiber 9.6.1 / three-stdlib 2.36.1；`draco3d`、`meshoptimizer`、`@monogrid/gainmap-js 3.4.0` 已在 node_modules | package.json |
| r3f `<Canvas shadows>` 设 `PCFSoftShadowMap`；three r185 警告"PCFSoftShadowMap has been deprecated"并回退 PCFShadowMap。`shadows={{ type: THREE.PCFShadowMap }}` 消除警告 | fiber dist :15769-15785 |
| r185 的 PCF 已是 5 采样 Vogel 盘 + IGN 抖动，`shadow.radius` 有效 | `shadowmap_pars_fragment.glsl.js:117-150` |
| **DirectionalLight 阴影相机默认 ±5 m**；花园 12.8×8.6 m → 当前两侧花床的阴影被裁掉 | `DirectionalLightShadow.js:16` |
| r3f 默认 `antialias:true`，`toneMapping=ACESFilmic`，`outputColorSpace=sRGB` | fiber dist |
| drei `<Environment preset>` 从 CDN 拉 HDR（需网络）；`files` 走 `RGBELoader`；带 children 时走 `EnvironmentPortal`：children 渲染进 cube RT，`frames=1` 只渲一次，three 自动 PMREM → **"Sky 生成 PMREM"零资产可行** | `drei/core/Environment.js`、`WebGLEnvironments.js` |
| drei `ContactShadows` 每帧整场景再渲一遍 + 模糊 → 不用；用 `InstancedMesh` 贴片 | `drei/core/ContactShadows.js` |
| drei `<Instances>` 每实例一个 React 组件，`limit` 1000 → 不适合几万张叶卡（用原生 `InstancedMesh`） | `drei/core/Instances.js` |
| drei `useGLTF`：DRACO 解码器默认 CDN；**Meshopt 解码器默认内置** → 用 `EXT_meshopt_compression` 即可离线 | `drei/core/Gltf.js` |
| 任何材质（含 `MeshDepthMaterial`）渲染 `InstancedMesh` 时自动加 `instancing` define；`MeshDepthMaterial` 支持 `map/alphaTest` → 实例化 alpha 裁剪叶卡的阴影可行 | `WebGLPrograms.js`、`MeshDepthMaterial.js` |
| `Material.onBeforeCompile` + `customProgramCacheKey` 存在 | `Material.js` |
| three-stdlib 导出 `mergeBufferGeometries / Sky / RGBELoader / MeshoptDecoder`；three examples 有 `GLTFExporter`（依赖 DOM canvas，Node 不可用）、`BufferGeometryUtils.mergeGeometries` | |
| npm：`@react-three/postprocessing 3.1.1` peer fiber ≥ 9.7.0（我们 9.6.1）→ 不做后处理；`@gltf-transform/{core,functions} 4.5.0` Node 原生可用 | npm registry |
| Vite 默认 `assetsInclude` 不含 `.hdr/.glb` → 用 `?url` 或加 `assetsInclude` | vite |
| 运行时抓手：`window.__garden.bridgeRef.current.get()` → `{camera, gl, size, controls}`，`gl.info` 可读 draw calls/三角形/纹理数；`captureRef` 走 `toDataURL` | `sceneApi.js`、`CameraBridge.jsx` |

**基线实测**（默认设计，1440×900，headless）：环绕 3283 calls / 51,938 tris / 517 geometries / 16 textures / 8 programs；平面 2019 calls / 27,338 tris。一株绣球 = 5 叶卡 + 5×(1 球 + 22 小花卡) = **120 个 mesh**；一株月季 **124 个**。

## 2. 模块 A：光照 / 环境 / 地面

**文件与 API**
- `W/scene/Environment.jsx`（重写灯光与环境；PlanGrid 保留）
- `W/scene/ground.js`（新）：`getGroundMaterial(kind: "lawn"|"soil"|"mulch"|"terrace"|"gravel", { repeatM })` 程序化 512px canvas 纹理 + 材质缓存
- `W/scene/ContactBlobs.jsx`（新）：一个 `InstancedMesh` 的地面接触阴影贴片
- `W/scene/Terrain.jsx`：只换材质（草坪顶面/床板/台地面），点击逻辑不动
- `W/GardenScene.jsx` 仅改 `<Canvas>` 一行 props（`SEAM:renderer`）

**灯光**（环绕模式；平面模式保持"纸面"）
- 太阳：`<directionalLight color="#fff1dc" intensity≈2.6 position=归一化(sunPosition)×18 castShadow shadow-mapSize=[2048,2048] shadow-camera-left/right/top/bottom=±max(widthM,depthM)*0.7 shadow-camera-near=1 far=45 shadow-bias=-0.0004 shadow-normalBias=0.03 shadow-radius=3 />`。
- `shadows={{ type: THREE.PCFShadowMap }}`。不用 VSM（薄叶卡会漏光）。
- `<hemisphereLight args={["#cfe3ff", "#65763f", 0.5]} />` + `ambientLight 0.15`。

**环境光照：Sky 生成 PMREM（默认）**：`<Environment frames={1} resolution={256} environmentIntensity={0.7}><Sky sunPosition=同上 turbidity=4 rayleigh=1.3 /><mesh 大地面盘 color="#4f6a38" position-y=-0.5/></Environment>`；零资产、无网络。（备选 Poly Haven CC0 1k HDR ≈1.1–1.4 MB，本轮不用。）

**地面材质**（`ground.js`）：草坪 3 层短笔触绿色 + 噪声，`map` + 灰度 `bumpMap`（bumpScale 0.02）+ `roughnessMap`；床土/护根棕色斑点 + 树皮片；台地面偏干草绿。防平铺：`onBeforeCompile` 二次采样（UV 旋转 37°、缩放 0.53）按 0.5 混合；`customProgramCacheKey` 固定字符串。草坪保留 box mesh 与 `isLawnMiss` 逻辑。

**接触阴影**：`ContactBlobs.jsx`：64px 径向渐变 CanvasTexture 圆片，`MeshBasicMaterial transparent depthWrite=false opacity≈0.35 color="#1b2a12"`，一个 `InstancedMesh` 覆盖全部株（位置来自 `resolveSpecimenPositions` + `surfaceYAt`，半径 = 冠幅×0.45，y+0.012），平面模式不挂。

**删除**：旧 `ambientLight 0.72 + 单方向光`、`Terrain.jsx` 里平涂材质。成本：+1 draw，+3 张 512² 纹理（~8 MiB），PMREM ~3 MiB。

## 3. 模块 B：物种级程序化模型

**架构**：`recipe → parts → 每个 part 一个 InstancedMesh（按物种组，不是按株）`。

- `W/scene/plants/recipes.js`（新）：46 个配方 + `recipeFor(profile)`（`RECIPES[id]` → `FORM_DEFAULTS[type:form]` → `TYPE_DEFAULTS[type]`）。
- `W/scene/plants/painters/*.js`（新，从 `foliage.js` 拆出）：512px 画笔，烘焙明暗与 alpha；`foliage.js` 保留缓存与材质工厂，签名扩展为 `getCardMaterial(kind, color, { species })`。
- `W/scene/plants/InstancedCards.jsx`（新）：原生 `THREE.InstancedMesh`，`useLayoutEffect` 由确定性生成器填 `instanceMatrix` + `instanceColor`；`castShadow` + `customDepthMaterial`；`frustumCulled=false`。
- `W/scene/plants/parts.js`（新）：`canopyCards`、`bloomCluster`、`trunk`（`mergeGeometries`）、`stems`、`planDisc`。
- `W/scene/plants/PlantBodies.jsx`（新，分派器）：`<PlantBodies profile specimens color selectedIndex />`；有 glTF 资产时渲染 `PlantModelCluster`，否则 `RecipeCluster`。
- `W/scene/Planting.jsx`：`PlantCluster` 改为渲染一次 `<PlantBodies>` + 每株 `SpecimenHitProxy`（不变）+ 选中环。
- `W/scene/plants/wind.js`（新）：共享 `windUniforms = { uTime }`，`applyWind(material, amp)` 用 `onBeforeCompile` 注入顶点偏移，同时应用到深度材质：

```js
material.onBeforeCompile = (shader) => {
  shader.uniforms.uTime = windUniforms.uTime;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nuniform float uTime;")
    .replace("#include <begin_vertex>", `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 wp = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      #else
        vec3 wp = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      #endif
      transformed.xz += sin(uTime * 1.4 + wp.x * 0.9 + wp.z * 0.7) * ${amp} * uv.y;`);
};
material.customProgramCacheKey = () => `wind:${amp}`;
```

- **法线弯曲**：每实例 `aCenterDir` InstancedBufferAttribute，`onBeforeCompile` 里 `objectNormal = normalize(mix(objectNormal, aCenterDir, 0.7))`；贴图内烘焙底暗顶亮。花瓣卡 `PlaneGeometry(1,1,1,3)` 顶点弯曲 15–25°。
- **LOD**：远处按 `lod.farCards` 比例隐藏实例（改 `instancedMesh.count`）。
- **平面模式**：每株保留一张水平"足迹卡"。

**配方格式**

```js
hydrangea: {
  silhouette: "shrub-mound",
  leaf:  { painter: "broad-serrate", color: "#4f7344", cards: 110, size: 0.22 },
  bloom: { painter: "mophead", color: "selection", count: [5, 9], size: 0.18, placement: "surface" },
  stem:  { kind: "twiggy", color: "#6b5a3e" },
  colorTarget: "bloom",
  plan: { disc: true }, wind: 0.02, lod: { farCards: 0.4 }
}
```

**46 种配方分配**（`silhouette / leaf painter / bloom painter`；★ = 目前无 `form` 的 13 种）

| 物种 | 分配 |
|---|---|
| 绣球 hydrangea、木绣球 viburnum | shrub-mound / broad-serrate / **mophead** |
| ★灌木月季 rose | shrub-upright / pinnate-glossy / **rose-layered** |
| ★常绿结构灌木 evergreen | **shrub-ovoid** / tiny-glossy / 无花 |
| 小叶黄杨 boxwood dome / tiny；山茶 camellia dome / glossy-ovate / rose-layered；杜鹃 azalea dome / small-ovate / **funnel-mass**；栀子 gardenia dome / glossy / rose-layered(白) |
| ★紫丁香 lilac | **tree-shrub** / heart / **panicle** |
| ★锦带花 weigela | shrub-arching / ovate / **tubular-cluster** |
| ★绣线菊 spirea | shrub-mound-low / small-ovate / **corymb-flat** |
| ★南天竹 nandina | **shrub-cane** / pinnate-red（colorTarget: leaf）/ **berry-cluster** |
| ★桂花 osmanthus | tree-round-dense / glossy-ovate / **axillary-dots** |
| ★鸡爪槭 maple | **tree-layered** / **palmate**（colorTarget: leaf）/ 无花 |
| ★紫薇 crape-myrtle | tree-vase / ovate / **panicle** |
| ★玉兰 magnolia | tree-upright / sparse-ovate / **cup-large** |
| 芍药 peony clump / lobed-peony / **peony-bomb**；天蓝绣球 phlox clump / lanceolate / **panicle-dome**；八宝景天 sedum mound / fleshy-round / **umbel-flat**；大花葱 allium bulb-stem / strap / **allium-sphere** |
| 薰衣草 lavender | **spike-clump** / linear-grey / **spike-lavender**；蓝紫宿根组合 perennial、林荫鼠尾草 salvia、猫薄荷 catmint、大花飞燕草 delphinium、筋骨草 ajuga → spike-clump 变体 |
| 鸢尾 iris | fan / sword / **iris-flower** |
| 萱草 daylily fountain / strap / **trumpet**；百合 lily bulb-stem / lanceolate / **trumpet-recurved**；郁金香 tulip bulb-stem / sword / **cup-tulip**；洋水仙 narcissus bulb-stem / linear / **narcissus-corona** |
| 玉簪 hosta rosette / **broad-ribbed**；矾根 heuchera rosette / lobed-round（colorTarget: leaf）；观赏蕨 fern rosette / **frond** |
| 落新妇 astilbe | clump / pinnate / **plume** |
| 松果菊 echinacea daisy-stems / lanceolate / **cone-daisy**；金光菊 rudbeckia 同 + 深色心；大滨菊 shasta-daisy + 黄心 |
| 石竹 dianthus mound / linear / **button**；铺地百里香 thyme mat / tiny / button-mass |
| 观赏草组合 grass fountain / **blade** / **bottlebrush-plume**；细叶芒 miscanthus fountain-tall / blade / **silver-plume**；苔草 carex fountain-low / fine-blade（colorTarget: leaf） |
| ★铁线莲 clematis obelisk / ovate / **star-flat**；★藤本月季 climbing-rose obelisk / pinnate / rose-layered；★金银花 honeysuckle obelisk / ovate / **tubular-pair** |

Painter 清单（512px）：叶 16 种（broad-serrate, pinnate-glossy, tiny-glossy, glossy-ovate, heart, ovate, small-ovate, pinnate-red, palmate, linear-grey, sword/strap, broad-ribbed, frond, blade, fleshy-round, lobed）；花 21 种（mophead, rose-layered, funnel-mass, panicle, tubular-cluster, corymb-flat, berry-cluster, axillary-dots, cup-large, peony-bomb, umbel-flat, allium-sphere, spike, iris-flower, trumpet, cup-tulip, narcissus-corona, plume, cone-daisy, button, star-flat）。

**成本估算**：512² RGBA + mip ≈ 1.33 MiB；叶 ≈ 16 张 ≈ 21 MiB；花按(物种×选色)缓存，典型 ~11 MiB；总计典型 ~55 MiB，上限 ~100 MiB（LRU 32 张 + dispose）。每株：乔木 ~600 tris 树干 + 220 叶卡；灌木 120 叶卡 + 6–12 花簇；宿根 40 叶卡 + 8 茎 + 8 花；草 24 叶卡 + 6 穗。默认设计约 60k 实例、~150k tris。Draw call：每物种组 3–4 part × 2（阴影）≈ 8；8 种 ≈ 64 + 地形结构 ~30 → **< 120**。

**删除**：`forms.jsx` 全部、`FoliageCards.jsx`、`GardenPlant.jsx`、`foliage.js` 中 256px painter；`Structures.jsx` 的 `ExistingTree` 改用 `tree-round` 配方。
**测试**：`recipes.test.js`（46 个目录 id + 各 type 的自定义植物都能解析、painter key 存在）；`parts.test.js`（生成器确定性、实例数在预算内）。

## 4. 模块 C：glTF 资产管线（可选）

- `W/scene/plants/PlantModel.jsx`：`hasPlantModel(speciesId)`、`preloadPlantModels(speciesIds)`、`<PlantModelCluster profile specimens color />`；`useGLTF(url)`（meshopt 默认）→ 每个 mesh part 一个 `InstancedMesh`；归一化：脚本已缩放到 1 m 高、地面中心为原点，运行时 `scale = matureHeightM × jitter`；`tint` 指定材质名 → clone 材质设 `color`。
- **Suspense 隔离**：`PlantBodies` 里 `<Suspense fallback={<RecipeCluster/>}>` 包 `PlantModelCluster`。
- `W/scene/plants/modelManifest.js`：`manifest.json` + `import.meta.glob("…/models/*.glb", { eager: true, query: "?url", import: "default" })`。
- 清单格式 `R/src/assets/plants/manifest.json`：`{ "version": 1, "models": { "maple": { "file", "source", "license", "heightM", "spreadM", "pivot": "ground-center", "yaw", "fit": "height"|"box", "tint": {...}, "alphaTest", "castShadow", "triangles", "lod": [...] } } }`；CC-BY 资产在 `CREDITS.md` 记录。
- 离线脚本 `R/scripts/normalize-plant-model.mjs`：`@gltf-transform/core + functions`：`dedup → prune → flatten → join → weld → center({pivot:"below"}) → 缩放到 1 m 高 → textureCompress(webp, ≤1024) → simplify → meshopt()`；输入 `R/src/assets/plants/incoming/<id>.glb`。
- **资产调研**：Poly Haven（CC0；`fern_02` 1.1 MB、`grass_medium_02` 0.8 MB 可直接用；乔木过大）；Sketchfab CC-BY 低模（绣球 1,240 面、月季 19k、鸡爪槭 54k、玉簪 990、郁金香包）需署名与人工下载；Quaternius Ultimate Stylized Nature / Stylized Nature MegaKit（CC0，GLB 见 poly.pizza bundle）：枫树、松、灌木、花丛可作风格化候选；Kenney Nature Kit（CC0）风格不搭。结论：C 的价值在乔木与实验；≥ 33 种只能靠 B。

## 5. 模块 D：AI 生成贴图（本轮不做，设计保留）

- Go 新增 `POST /api/imagegen {provider, prompt, size, background?}` → PNG；OpenAI 透传 `background:"transparent"`。
- `R/scripts/generate-plant-textures.mjs`：每种 3 张（flower-top / flower-side / leaf），绿幕色键去背（`pngjs`），写 `R/src/assets/plants/textures/<id>-*.png` + manifest；`--dry-run` 输出张数与预算。
- `W/scene/plants/textureOverrides.js` 覆盖表；`getCardMaterial(kind, color, { species })` 先查覆盖。
- 费用粗估：每种 $0.12–0.5，全量 $6–25（2026 价目需核实）。

## 6. 探索/验证协议（按裁决简化为 before/after）

- `R/scripts/model-fidelity-shots.mjs`（沿用 `stage1-shots.mjs` 模式）：样例设计（scratch DB `POST /api/designs`：绣球 ×3 半阴床、薰衣草 ×6 挡土墙沿、鸡爪槭 ×1）+ 默认设计；机位 `eye`（`[1.5, 1.6, 5.5]` 注视 `[0.5, 0.7, -0.6]`）、`close`（每物种特写：株心前 2.2 m、高 1.3 m）、`plan`；读 `gl.info.render.{calls,triangles}`、`gl.info.memory.{geometries,textures}`、`programs.length`、`window.__garden.stats()`（B 暴露：纹理字节数、实例总数）；`page.on("request")` 断言无非 `127.0.0.1` 请求；`pngjs` 拼接 before/after 对比图 → `R/docs/plans/2026-09-04-stage2/model-fidelity/{after/*.png, contact-sheet.png, metrics.md}`（`before/` 由主会话预先放入阶段 1 截图）。
- 验收：识别性（特写不看标签能认出物种）；平面模式三种都有色块足迹、纸面无阴影噪声；性能 draw calls ≤ 300（目标 ≤ 150）、三角形 ≤ 400k、纹理显存 ≤ 64 MiB；无叠影（`stats().instances` 与配方预算一致 + 截图复审）；`captureRef` PNG 非空；`probe:drag` 与 `verify:plan` 通过；离线无 CDN 请求。

## 7. 风险

- 纹理显存：花贴图按选色缓存 → LRU 32 张 + dispose；测试环境不创建 canvas。
- alpha 排序：叶/花一律 `alphaTest` 裁剪；只有接触贴片/环 `transparent + depthWrite:false`。
- 叶卡阴影痤疮：`normalBias 0.03 + bias -0.0004`，`shadow.radius 3`；深度材质与主材质共用同一风偏移。
- 法线弯曲/风的 program 数：必须设 `customProgramCacheKey`（< 20）。
- Suspense 整场消失：glTF 只能在局部 Suspense 里加载。
- CC-BY 署名与 NC 排除；Sketchfab 需人工下载。
- 中文标签/平面符号/命中代理/拖拽路径不受影响；模型不挂指针事件。
- Vite 资产类型：`.hdr/.glb` 走 `?url` 或 `assetsInclude`。

## 8. 文件所有权（A / B0 / C 并行；B1–B4 并行）

| 方 | 独占文件 |
|---|---|
| A 光照/地面 | `W/scene/Environment.jsx`、`W/scene/Terrain.jsx`（材质行）、`W/scene/ground.js`、`W/scene/ContactBlobs.jsx`、`W/GardenScene.jsx` 的 `<Canvas>` props 一行（`SEAM:renderer`） |
| B0 基础设施 + 3 样例 | `W/foliage.js`、`W/scene/plants/painters/*`、`W/scene/plants/recipes.js`（46 条骨架，3 条完整）、`W/scene/plants/parts.js`、`W/scene/plants/InstancedCards.jsx`、`W/scene/plants/wind.js`、`W/scene/plants/PlantBodies.jsx`、删除 `forms.jsx`/`FoliageCards.jsx`/`GardenPlant.jsx`、`W/scene/Planting.jsx`、`W/scene/Structures.jsx`（仅 `ExistingTree`）、风格指南 `W/scene/plants/STYLE.md` |
| B1–B4 画笔与配方 | 各自的 `painters/<group>-*.js` 与 `recipes.js` 中自己物种的条目（按物种分组，避免同一行冲突：recipes 拆成 `recipes/shrubs.js`、`recipes/trees-climbers-groundcover.js`、`recipes/perennials.js`、`recipes/grasses-bulbs.js`，`recipes.js` 只做合并） |
| C glTF 管线 | `W/scene/plants/PlantModel.jsx`、`W/scene/plants/modelManifest.js`、`R/src/assets/plants/manifest.json`、`models/*`、`CREDITS.md`、`R/scripts/normalize-plant-model.mjs`、`package.json`（devDeps `@gltf-transform/*`）、`R/vite.config.js`（assetsInclude） |
| 集成 / 验证 | `W/scene/GardenWorld.jsx`、`R/scripts/model-fidelity-shots.mjs`、`R/docs/plans/2026-09-04-stage2/model-fidelity/`、文档 |

接缝契约：`<PlantBodies profile specimens color selectedIndex />`（B0 定义）；`hasPlantModel(id) / preloadPlantModels(ids) / <PlantModelCluster profile specimens color />`（C）；`getGroundMaterial(kind, opts)`（A）；`windUniforms`（B0）。
