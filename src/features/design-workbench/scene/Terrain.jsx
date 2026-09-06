import { useMemo } from "react";
import * as THREE from "three";

import {
  BED_SLAB_HEIGHT,
  areaFootprint,
  areaPoints,
  areaTopY,
  circlePolygonPoints,
  findTemplateItem,
  groundYAt,
  isPolygon,
  rectPolygonPoints,
  shapePoints2D,
  templateSize
} from "../geometry.js";
import { HoverFootprint, useHoverable } from "../interaction/HitProxy.jsx";
import { DRAG_MOVE_THRESHOLD_PX, shouldIgnorePointerMissed } from "../interaction/useDragTool.js";
import { DrawPreview } from "./DrawPreview.jsx";
import { selectionSetOf } from "../store/selectionSet.js";
import { PolygonOutline, SelectionFootprint, isInSelectionSet } from "./markers.jsx";
import { PolygonHandles } from "./PolygonHandles.jsx";
import { getGroundMaterial } from "./ground.js";
import { surfaceMaterialFor } from "./surfaceMaterials.js";

// —— 数据驱动地形 ——
// 草坪底座 + 台地（terraces）+ 表面（surfaces：小径 / 铺装 / 砾石 / 草坪 / 木平台）+ 种植床（plantableAreas）
// + 禁植区（exclusionAreas），全部来自模板数据，建造模式下可点选、可悬停、可拖拽。
// 绘制顺序：草坪 → 台地 → 表面 → 床 → 禁植区 → 选中多边形的顶点手柄 → 绘制预览。
// 地面材质（草坪顶 / 床板 / 台地面）来自 ground.js 的 getGroundMaterial：程序化贴图按世界坐标平铺、模块级缓存，
// 三种几何体共用一个 program；表面（小径 / 铺装 …）沿用 surfaceMaterials.js。
// 三种区域都支持矩形 / 圆形 / 多边形：轮廓统一由 areaOutline 变成 THREE.Shape ——
// 床是 ExtrudeGeometry（厚 BED_SLAB_HEIGHT 的实心板），表面与禁植区是贴地的 ShapeGeometry；
// 2D 形状坐标是 (x, −z)（shapePoints2D）：group 绕 X 轴转 −90° 后，形状的 +y 指向世界 −z、挤出方向指向世界 +y。
// beginDrag(event, target)：交互层 useDragTool 的入口，target = { kind, id }；顶点手柄用 { kind: "vertex", … }。

export const AREA_CIRCLE_SEGMENTS = 48;
export const BED_COLOR = "#8a6f4d";
export const EXCLUSION_COLOR = "#cf6c5a";

// 草坪底座收到的 click 是否算「点空」（清除选中）。用 click 而不是 pointerdown：plan 模式左键拖空白是平移、
// 环绕模式是旋转，按下时就清选中会让每次导航都丢掉选中。r3f 的 click 带 delta（按下到松开移动的像素）：
//   - 移动超过阈值（平移 / 旋转 / 拖拽）不算；
//   - 刚拖完对象或 attach 落下后的 click（点空守卫）不算；
//   - 草坪必须是指针下最近的可交互对象：r3f 只按「按下时也命中」派发 click，不看前面有没有别的对象，
//     所以按在植株 / 床位上再松开时草坪也会收到 click，不能把刚点选的对象又取消掉。
export function isLawnMiss(event) {
  if ((event?.delta ?? 0) > DRAG_MOVE_THRESHOLD_PX) return false;
  if (shouldIgnorePointerMissed()) return false;
  const nearest = event?.intersections?.[0];
  return !nearest || nearest.eventObject === event.eventObject;
}

// 区域相对锚点的本地轮廓：多边形取 points，圆取 48 段，矩形取 4 角。
// ShapeGeometry / ExtrudeGeometry 的 UV 就是这些米制坐标，表面贴图按米重复。
export function areaOutline(area, circleSegments = AREA_CIRCLE_SEGMENTS) {
  if (isPolygon(area)) return area.points.map(([x, z]) => [x, z]);
  if (area?.shape === "circle") return circlePolygonPoints(area.radius || 0, circleSegments);
  return rectPolygonPoints(area?.width || 0, area?.depth || 0);
}

// 轮廓的值键：模板每次编辑都克隆整棵对象树，按值记忆化避免拖拽期间每帧重建所有形状。
export function areaOutlineKey(area) {
  if (isPolygon(area)) return `polygon:${area.points.map((point) => point.join("/")).join(";")}`;
  return `${area?.shape || "rectangle"}:${area?.width || 0}:${area?.depth || 0}:${area?.radius || 0}`;
}

function useAreaShape(area) {
  const key = areaOutlineKey(area);
  return useMemo(
    () => new THREE.Shape(shapePoints2D(areaOutline(area)).map(([x, y]) => new THREE.Vector2(x, y))),
    // 只按轮廓的值重建（area 对象每次模板编辑都是新引用）
    [key] // eslint-disable-line react-hooks/exhaustive-deps
  );
}

const AREA_KINDS = ["area", "exclusion", "surface"];

// 选中的多边形区域（床 / 禁植区 / 表面）→ 显示顶点手柄。
export function selectedPolygonArea(template, selection) {
  if (!selection || !AREA_KINDS.includes(selection.kind)) return null;
  const area = findTemplateItem(template, selection.kind, selection.id);
  return isPolygon(area) ? { kind: selection.kind, area } : null;
}

// selection：单选（多边形顶点手柄只为单选渲染，GardenWorld 在多选时传 null）；selectionSet（多选，F4）：选择集
// [selection, ...extra]，集合里的每个台地 / 表面 / 床位 / 禁植区都画金色足迹 / 描边；缺省由 selection 单项构成。
export function Terrain({ template, interactive, selection, selectionSet, beginDrag, onSelect }) {
  const { widthM, depthM } = templateSize(template);
  const set = selectionSet || selectionSetOf(selection, []);
  const polygon = selectedPolygonArea(template, selection);
  return (
    <group>
      <mesh
        receiveShadow
        position={[0, -0.04, 0]}
        material={getGroundMaterial("lawn")}
        onClick={(event) => {
          if (!isLawnMiss(event)) return;
          event.stopPropagation();
          onSelect(null);
        }}
      >
        <boxGeometry args={[widthM + 0.6, 0.08, depthM + 0.6]} />
      </mesh>
      {(template?.terraces || []).map((terrace) => (
        <TerraceBlock
          key={terrace.id}
          terrace={terrace}
          interactive={interactive}
          selected={isInSelectionSet(set, "terrace", terrace.id)}
          beginDrag={beginDrag}
        />
      ))}
      {(template?.surfaces || []).map((area) => (
        <SurfacePatch
          key={area.id}
          template={template}
          area={area}
          interactive={interactive}
          selected={isInSelectionSet(set, "surface", area.id)}
          beginDrag={beginDrag}
        />
      ))}
      {(template?.plantableAreas || []).map((area) => (
        <BedSlab
          key={area.id}
          template={template}
          area={area}
          interactive={interactive}
          selected={isInSelectionSet(set, "area", area.id)}
          beginDrag={beginDrag}
        />
      ))}
      {(template?.exclusionAreas || []).map((area) => (
        <ExclusionPatch
          key={area.id}
          template={template}
          area={area}
          interactive={interactive}
          selected={isInSelectionSet(set, "exclusion", area.id)}
          beginDrag={beginDrag}
        />
      ))}
      {polygon ? (
        <PolygonHandles
          template={template}
          areaKind={polygon.kind}
          area={polygon.area}
          interactive={interactive}
          beginDrag={beginDrag}
          selectedIndex={Number.isInteger(selection?.vertexIndex) ? selection.vertexIndex : null}
        />
      ) : null}
      <DrawPreview template={template} />
    </group>
  );
}

function Footprint({ selected, hovered, ...props }) {
  if (selected) return <SelectionFootprint {...props} />;
  if (hovered) return <HoverFootprint {...props} />;
  return null;
}

// 区域的选中 / 悬停反馈：矩形与圆形沿用足迹描边框（金色 / 白色），多边形沿边描线。
// 多边形描线关闭深度测试（与顶点手柄一致）：表面 / 禁植区比床板顶低，与种植床重叠的部分不能被床板吃掉。
function AreaFootprint({ area, selected, hovered, y }) {
  const key = areaOutlineKey(area);
  const points = useMemo(
    () => (isPolygon(area) ? areaPoints(area) : null),
    [key, area.x, area.z] // eslint-disable-line react-hooks/exhaustive-deps
  );
  if (!selected && !hovered) return null;
  if (points) {
    return (
      <PolygonOutline
        points={points}
        y={y}
        color={selected ? "#f3c64e" : "#ffffff"}
        opacity={selected ? 0.9 : 0.6}
        lineWidth={selected ? 2.5 : 2}
        depthTest={false}
        renderOrder={3}
      />
    );
  }
  const { x, z, width, depth } = areaFootprint(area);
  return <Footprint selected={selected} hovered={hovered} x={x} z={z} width={width} depth={depth} y={y} />;
}

function TerraceBlock({ terrace, interactive, selected, beginDrag }) {
  const { hovered, bind } = useHoverable({ interactive, kind: "terrace", id: terrace.id });
  const bodyHeight = Math.max(terrace.elevation, 0.02);
  return (
    <group>
      <mesh
        receiveShadow
        castShadow
        position={[terrace.x, bodyHeight / 2 - 0.02, terrace.z]}
        onPointerDown={interactive ? (event) => beginDrag(event, { kind: "terrace", id: terrace.id }) : undefined}
        {...bind}
      >
        <boxGeometry args={[terrace.width, bodyHeight + 0.02, terrace.depth]} />
        <meshStandardMaterial color="#d2c09c" roughness={0.98} />
      </mesh>
      <mesh receiveShadow position={[terrace.x, terrace.elevation + 0.005, terrace.z]} rotation={[-Math.PI / 2, 0, 0]} material={getGroundMaterial("terrace")}>
        <planeGeometry args={[Math.max(terrace.width - 0.1, 0.1), Math.max(terrace.depth - 0.1, 0.1)]} />
      </mesh>
      <Footprint
        selected={selected}
        hovered={hovered}
        x={terrace.x}
        z={terrace.z}
        width={terrace.width}
        depth={terrace.depth}
        y={terrace.elevation + 0.03}
      />
    </group>
  );
}

// 表面：贴地的 ShapeGeometry（米制 UV），材质按种类共享；跟随锚点处的地面标高。
function SurfacePatch({ template, area, interactive, selected, beginDrag }) {
  const { hovered, bind } = useHoverable({ interactive, kind: "surface", id: area.id });
  const shape = useAreaShape(area);
  const y = areaTopY(template, "surface", area);
  return (
    <group>
      <mesh
        receiveShadow
        position={[area.x, y, area.z]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={surfaceMaterialFor(area.surface)}
        onPointerDown={interactive ? (event) => beginDrag(event, { kind: "surface", id: area.id }) : undefined}
        {...bind}
      >
        <shapeGeometry args={[shape]} />
      </mesh>
      <AreaFootprint area={area} selected={selected} hovered={hovered} y={y + 0.01} />
    </group>
  );
}

// 种植床：从锚点处的地面向上挤出 BED_SLAB_HEIGHT 的实心板（矩形 / 圆形 / 多边形同一条路径）。
function BedSlab({ template, area, interactive, selected, beginDrag }) {
  const { hovered, bind } = useHoverable({ interactive, kind: "area", id: area.id });
  const shape = useAreaShape(area);
  const extrudeArgs = useMemo(() => [shape, { depth: BED_SLAB_HEIGHT, bevelEnabled: false }], [shape]);
  const y = groundYAt(template, area.x, area.z);
  return (
    <group>
      <mesh
        receiveShadow
        castShadow
        position={[area.x, y, area.z]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={getGroundMaterial("soil")}
        onPointerDown={interactive ? (event) => beginDrag(event, { kind: "area", id: area.id }) : undefined}
        {...bind}
      >
        <extrudeGeometry args={extrudeArgs} />
      </mesh>
      <AreaFootprint area={area} selected={selected} hovered={hovered} y={areaTopY(template, "area", area) + 0.01} />
    </group>
  );
}

// 禁植区：红色半透明的贴地 ShapeGeometry。
function ExclusionPatch({ template, area, interactive, selected, beginDrag }) {
  const { hovered, bind } = useHoverable({ interactive, kind: "exclusion", id: area.id });
  const shape = useAreaShape(area);
  const y = areaTopY(template, "exclusion", area);
  return (
    <group>
      <mesh
        position={[area.x, y, area.z]}
        rotation={[-Math.PI / 2, 0, 0]}
        onPointerDown={interactive ? (event) => beginDrag(event, { kind: "exclusion", id: area.id }) : undefined}
        {...bind}
      >
        <shapeGeometry args={[shape]} />
        <meshBasicMaterial color={EXCLUSION_COLOR} transparent opacity={0.3} depthWrite={false} />
      </mesh>
      <AreaFootprint area={area} selected={selected} hovered={hovered} y={y + 0.055} />
    </group>
  );
}
