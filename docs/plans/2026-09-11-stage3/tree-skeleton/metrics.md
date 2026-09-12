# 阶段 3 骨架乔木：指标

生成：2026-09-12T01:30:55.147Z（scripts/tree-skeleton-shots.mjs）

| 设计 / 机位 | draw calls | 三角形 | programs(gl) | 实例 | 部件 | 贴图数 / MiB |
|---|---:|---:|---:|---:|---:|---:|
| default/orbit | 129 | 120,560 | 19 | 5,081 | 25 | 13 / 8.3 |
| default/eye-plum | 118 | 120,448 | 19 | 5,081 | 25 | 13 / 8.3 |
| default/plan | 102 | 67,829 | 29 | 5,136 | 34 | 20 / 10.7 |
| sample/eye | 112 | 239,506 | 18 | 1,473 | 21 | 9 / 5.0 |
| sample/close-maple | 96 | 181,411 | 18 | 1,473 | 21 | 9 / 5.0 |
| sample/eye-maple | 89 | 181,297 | 18 | 1,473 | 21 | 9 / 5.0 |
| sample/close-osmanthus | 113 | 239,510 | 18 | 1,473 | 21 | 9 / 5.0 |
| sample/eye-osmanthus | 109 | 220,161 | 18 | 1,473 | 21 | 9 / 5.0 |
| sample/close-crape-myrtle | 111 | 233,502 | 18 | 1,473 | 21 | 9 / 5.0 |
| sample/eye-crape-myrtle | 115 | 239,538 | 18 | 1,473 | 21 | 9 / 5.0 |
| sample/close-magnolia | 106 | 214,128 | 18 | 1,473 | 21 | 9 / 5.0 |
| sample/eye-magnolia | 115 | 239,538 | 18 | 1,473 | 21 | 9 / 5.0 |
| sample/close-custom-tree | 89 | 200,617 | 18 | 1,473 | 21 | 9 / 5.0 |
| sample/eye-custom-tree | 92 | 181,352 | 18 | 1,473 | 21 | 9 / 5.0 |
| sample/plan | 90 | 121,373 | 27 | 1,479 | 27 | 15 / 7.0 |

预算：draw calls ≤ 300、三角形 ≤ 400,000、程序 < 20（只核默认设计环绕视角；平面模式的 programs 是累计缓存，只作记录）。

| 检查 | 值 | 上限 | 结果 |
|---|---:|---:|---|
| orbit draw calls | 129 | 300 | PASS |
| orbit triangles | 120,560 | 400,000 | PASS |
| orbit texture bytes | 8,738,129 | 67,108,864 | PASS |
| orbit programs | 19 | 20 | PASS |
| plan draw calls | 102 | 300 | PASS |
| plan triangles | 67,829 | 400,000 | PASS |
| plan texture bytes | 11,184,804 | 67,108,864 | PASS |

## 控制台错误 / 警告

- warning: THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.
- warning: [.WebGL-0x10c004e5600]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels
- warning: [.WebGL-0x10c004e5600]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels
- warning: [.WebGL-0x10c004e5600]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels
- warning: [.WebGL-0x10c004e5600]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels (this message will no longer repeat)
- warning: THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.

## 备注

- default/orbit: {"calls":129,"triangles":120560,"programs":19,"plants":{"instances":5081,"parts":25,"textures":{"count":13,"bytes":8738129},"programs":19}}
- default/eye-plum: {"calls":118,"triangles":120448,"programs":19,"plants":{"instances":5081,"parts":25,"textures":{"count":13,"bytes":8738129},"programs":19}}
- default/plan: {"calls":102,"triangles":67829,"programs":29,"plants":{"instances":5136,"parts":34,"textures":{"count":20,"bytes":11184804},"programs":29}}
- sample design design_1789176581286419000 created on south-backyard-v1
- sample/eye: {"calls":112,"triangles":239506,"programs":18,"plants":{"instances":1473,"parts":21,"textures":{"count":9,"bytes":5242877},"programs":18}}
- sample/close-maple: {"calls":96,"triangles":181411,"programs":18,"plants":{"instances":1473,"parts":21,"textures":{"count":9,"bytes":5242877},"programs":18}}
- sample/eye-maple: {"calls":89,"triangles":181297,"programs":18,"plants":{"instances":1473,"parts":21,"textures":{"count":9,"bytes":5242877},"programs":18}}
- sample/close-osmanthus: {"calls":113,"triangles":239510,"programs":18,"plants":{"instances":1473,"parts":21,"textures":{"count":9,"bytes":5242877},"programs":18}}
- sample/eye-osmanthus: {"calls":109,"triangles":220161,"programs":18,"plants":{"instances":1473,"parts":21,"textures":{"count":9,"bytes":5242877},"programs":18}}
- sample/close-crape-myrtle: {"calls":111,"triangles":233502,"programs":18,"plants":{"instances":1473,"parts":21,"textures":{"count":9,"bytes":5242877},"programs":18}}
- sample/eye-crape-myrtle: {"calls":115,"triangles":239538,"programs":18,"plants":{"instances":1473,"parts":21,"textures":{"count":9,"bytes":5242877},"programs":18}}
- sample/close-magnolia: {"calls":106,"triangles":214128,"programs":18,"plants":{"instances":1473,"parts":21,"textures":{"count":9,"bytes":5242877},"programs":18}}
- sample/eye-magnolia: {"calls":115,"triangles":239538,"programs":18,"plants":{"instances":1473,"parts":21,"textures":{"count":9,"bytes":5242877},"programs":18}}
- sample/close-custom-tree: {"calls":89,"triangles":200617,"programs":18,"plants":{"instances":1473,"parts":21,"textures":{"count":9,"bytes":5242877},"programs":18}}
- sample/eye-custom-tree: {"calls":92,"triangles":181352,"programs":18,"plants":{"instances":1473,"parts":21,"textures":{"count":9,"bytes":5242877},"programs":18}}
- sample/plan: {"calls":90,"triangles":121373,"programs":27,"plants":{"instances":1479,"parts":27,"textures":{"count":15,"bytes":7340027},"programs":27}}
