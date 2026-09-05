# 阶段 2C 保真度验收指标

生成：2026-09-05T23:10:58.483Z（scripts/model-fidelity-shots.mjs）

## 机位指标

| 设计 / 机位 | draw calls | 三角形 | geometries | textures(gl) | programs(gl) | 实例 | 部件 | 贴图数 / MiB | 程序(stats) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| default/orbit | 112 | 41,318 | 77 | 27 | 17 | 4,521 | 20 | 13 / 8.3 | 17 |
| default/eye | 110 | 41,294 | 77 | 27 | 17 | 4,521 | 20 | 13 / 8.3 | 17 |
| default/plan | 89 | 27,696 | 103 | 31 | 26 | 4,572 | 28 | 20 / 10.7 | 26 |
| sample/eye | 90 | 15,342 | 68 | 20 | 18 | 1,406 | 10 | 6 / 4.0 | 18 |
| sample/close-hydrangea | 69 | 15,098 | 68 | 20 | 18 | 1,406 | 10 | 6 / 4.0 | 18 |
| sample/close-lavender | 84 | 15,270 | 68 | 20 | 18 | 1,406 | 10 | 6 / 4.0 | 18 |
| sample/close-maple | 76 | 15,182 | 68 | 20 | 18 | 1,406 | 10 | 6 / 4.0 | 18 |
| sample/plan | 76 | 9,888 | 90 | 21 | 28 | 1,417 | 14 | 10 / 5.3 | 28 |

## 预算核对（默认设计）

预算：draw calls ≤ 300（目标 ≤ 150）、三角形 ≤ 400,000、贴图 ≤ 64 MiB、程序 < 20。

程序数只核环绕视角：gl.info.programs 是渲染器的累计缓存，进平面模式后同一批材质再各编译一份无雾 / 无阴影变体（外加平面符号的 Line 材质，约 +10），所以「plan」行的 programs 只作记录。46 种同场的贴图预算见 dist/verify/species/metrics.md（npm run shots:species）。

| 检查 | 值 | 上限 | 结果 |
|---|---:|---:|---|
| orbit draw calls | 112 | 300 | PASS |
| orbit triangles | 41,318 | 400,000 | PASS |
| orbit texture bytes | 8,738,129 | 67,108,864 | PASS |
| orbit programs | 17 | 20 | PASS |
| plan draw calls | 89 | 300 | PASS |
| plan triangles | 27,696 | 400,000 | PASS |
| plan texture bytes | 11,184,804 | 67,108,864 | PASS |

## 离线断言

PASS：装载与截图全程没有 127.0.0.1 / localhost 以外的请求。

## 控制台错误 / 警告

- warning: THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.
- warning: [.WebGL-0x134004f8c00]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels
- warning: [.WebGL-0x134004f8c00]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels
- warning: [.WebGL-0x134004f8c00]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels
- warning: [.WebGL-0x134004f8c00]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels (this message will no longer repeat)
- warning: THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.

## 备注

- default orbit camera: {"kind":"perspective","zoom":1,"target":[0,0.55,0],"position":[7.68,6.4,9.6]}
- default/orbit: {"calls":112,"triangles":41318,"geometries":77,"textures":27,"programs":17,"plants":{"instances":4521,"parts":20,"textures":{"count":13,"bytes":8738129},"programs":17}}
- default/eye: {"calls":110,"triangles":41294,"geometries":77,"textures":27,"programs":17,"plants":{"instances":4521,"parts":20,"textures":{"count":13,"bytes":8738129},"programs":17}}
- default plan: zoom=68.11 labels=22
- default/plan: {"calls":89,"triangles":27696,"geometries":103,"textures":31,"programs":26,"plants":{"instances":4572,"parts":28,"textures":{"count":20,"bytes":11184804},"programs":26}}
- sample design design_1788649838739967000 created on south-backyard-v1
- sample/eye: {"calls":90,"triangles":15342,"geometries":68,"textures":20,"programs":18,"plants":{"instances":1406,"parts":10,"textures":{"count":6,"bytes":4194302},"programs":18}}
- sample/close-hydrangea: {"calls":69,"triangles":15098,"geometries":68,"textures":20,"programs":18,"plants":{"instances":1406,"parts":10,"textures":{"count":6,"bytes":4194302},"programs":18}}
- sample/close-lavender: {"calls":84,"triangles":15270,"geometries":68,"textures":20,"programs":18,"plants":{"instances":1406,"parts":10,"textures":{"count":6,"bytes":4194302},"programs":18}}
- sample/close-maple: {"calls":76,"triangles":15182,"geometries":68,"textures":20,"programs":18,"plants":{"instances":1406,"parts":10,"textures":{"count":6,"bytes":4194302},"programs":18}}
- sample plan: zoom=68.11 labels=18
- sample/plan: {"calls":76,"triangles":9888,"geometries":90,"textures":21,"programs":28,"plants":{"instances":1417,"parts":14,"textures":{"count":10,"bytes":5592402},"programs":28}}
