# 阶段 2C 保真度验收指标

生成：2026-09-05T22:23:54.969Z（scripts/model-fidelity-shots.mjs）

## 机位指标

| 设计 / 机位 | draw calls | 三角形 | geometries | textures(gl) | programs(gl) | 实例 | 部件 | 贴图数 / MiB | 程序(stats) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| default/orbit | 132 | 43,214 | 96 | 28 | 18 | 4,901 | 30 | 22 / 29.3 | 18 |
| default/eye | 129 | 43,182 | 96 | 28 | 18 | 4,901 | 30 | 22 / 29.3 | 18 |
| default/plan | 110 | 29,100 | 124 | 33 | 28 | 4,901 | 30 | 22 / 29.3 | 28 |
| sample/eye | 90 | 15,342 | 68 | 20 | 18 | 1,417 | 14 | 10 / 13.3 | 18 |
| sample/close-hydrangea | 69 | 15,098 | 68 | 20 | 18 | 1,417 | 14 | 10 / 13.3 | 18 |
| sample/close-lavender | 84 | 15,270 | 68 | 20 | 18 | 1,417 | 14 | 10 / 13.3 | 18 |
| sample/close-maple | 76 | 15,182 | 68 | 20 | 18 | 1,417 | 14 | 10 / 13.3 | 18 |
| sample/plan | 76 | 9,888 | 90 | 21 | 28 | 1,417 | 14 | 10 / 13.3 | 28 |

## 预算核对（默认设计）

预算：draw calls ≤ 300（目标 ≤ 150）、三角形 ≤ 400,000、贴图 ≤ 64 MiB、程序 < 20。

| 检查 | 值 | 上限 | 结果 |
|---|---:|---:|---|
| orbit draw calls | 132 | 300 | PASS |
| orbit triangles | 43,214 | 400,000 | PASS |
| orbit texture bytes | 30,758,222 | 67,108,864 | PASS |
| orbit programs | 18 | 20 | PASS |
| plan draw calls | 110 | 300 | PASS |
| plan triangles | 29,100 | 400,000 | PASS |
| plan texture bytes | 30,758,222 | 67,108,864 | PASS |

## 离线断言

PASS：装载与截图全程没有 127.0.0.1 / localhost 以外的请求。

## 控制台错误 / 警告

- warning: THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.
- warning: [.WebGL-0x134004f6800]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels
- warning: [.WebGL-0x134004f6800]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels
- warning: [.WebGL-0x134004f6800]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels
- warning: [.WebGL-0x134004f6800]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels (this message will no longer repeat)
- warning: THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.

## 备注

- default orbit camera: {"kind":"perspective","zoom":1,"target":[0,0.55,0],"position":[7.68,6.4,9.6]}
- default/orbit: {"calls":132,"triangles":43214,"geometries":96,"textures":28,"programs":18,"plants":{"instances":4901,"parts":30,"textures":{"count":22,"bytes":30758222},"programs":18}}
- default/eye: {"calls":129,"triangles":43182,"geometries":96,"textures":28,"programs":18,"plants":{"instances":4901,"parts":30,"textures":{"count":22,"bytes":30758222},"programs":18}}
- default plan: zoom=68.11 labels=24
- default/plan: {"calls":110,"triangles":29100,"geometries":124,"textures":33,"programs":28,"plants":{"instances":4901,"parts":30,"textures":{"count":22,"bytes":30758222},"programs":28}}
- sample design design_1788647015207353000 created on south-backyard-v1
- sample/eye: {"calls":90,"triangles":15342,"geometries":68,"textures":20,"programs":18,"plants":{"instances":1417,"parts":14,"textures":{"count":10,"bytes":13981010},"programs":18}}
- sample/close-hydrangea: {"calls":69,"triangles":15098,"geometries":68,"textures":20,"programs":18,"plants":{"instances":1417,"parts":14,"textures":{"count":10,"bytes":13981010},"programs":18}}
- sample/close-lavender: {"calls":84,"triangles":15270,"geometries":68,"textures":20,"programs":18,"plants":{"instances":1417,"parts":14,"textures":{"count":10,"bytes":13981010},"programs":18}}
- sample/close-maple: {"calls":76,"triangles":15182,"geometries":68,"textures":20,"programs":18,"plants":{"instances":1417,"parts":14,"textures":{"count":10,"bytes":13981010},"programs":18}}
- sample plan: zoom=68.11 labels=18
- sample/plan: {"calls":76,"triangles":9888,"geometries":90,"textures":21,"programs":28,"plants":{"instances":1417,"parts":14,"textures":{"count":10,"bytes":13981010},"programs":28}}
