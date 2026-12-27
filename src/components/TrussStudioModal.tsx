import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Check,
  FlipVertical2,
  Grid3x3,
  Magnet,
  Monitor,
  Move,
  RotateCcw,
  Spline,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { BlockType, RiggingProfileId, RiggingShapeParams } from '../types/stage';
import {
  RIGGING_PROFILES,
  RIGGING_SHAPE_LIMITS,
  RIGGING_SHAPE_PRESETS,
  compactRiggingShape,
  isLinearShapableTruss,
  normalizeRiggingShape,
  sampleRiggingCurve,
  type NormalizedRiggingShape,
} from '../stage/riggingShaper';

export type TrussStudioViewMode = 'front' | 'top' | 'orbit' | 'quad';

export interface TrussStudioModalProps {
  open: boolean;
  trussType: BlockType;
  fallbackLen?: number;
  initialShape?: RiggingShapeParams;
  selectedCount?: number;
  mode: 'draft' | 'selected';
  onClose: () => void;
  onApplySelected: (shape: RiggingShapeParams | undefined) => void;
  onTakeAndSnap: (shape: RiggingShapeParams | undefined, trussType: BlockType) => void;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Segment2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  depth: number;
  kind: 'chord' | 'brace' | 'rung' | 'spigot' | 'center';
}

function getCrossOffsets(profile: RiggingProfileId, hw: number): Array<[number, number]> {
  if (profile === 'tri') {
    return [
      [-hw, -hw * 0.72],
      [hw, -hw * 0.72],
      [0, hw * 0.92],
    ];
  }
  if (profile === 'ladder') {
    return [
      [0, -hw],
      [0, hw],
    ];
  }
  if (profile === 'heavy') {
    return [
      [-hw, -hw],
      [hw, -hw],
      [hw, hw],
      [-hw, hw],
      [-hw, 0],
      [hw, 0],
    ];
  }
  return [
    [-hw, -hw],
    [hw, -hw],
    [hw, hw],
    [-hw, hw],
  ];
}

function estimateTrussWeightKg(norm: NormalizedRiggingShape): number {
  const perMeter =
    norm.profile === 'heavy'
      ? 14.2
      : norm.profile === 'box'
      ? 7.8
      : norm.profile === 'tri'
      ? 5.6
      : 3.4;
  const sizeFactor = 0.65 + (norm.sectionSize / 0.24) * 0.35;
  const avgTaper = (1 + norm.taper) * 0.5;
  return Math.round(norm.length * perMeter * sizeFactor * avgTaper * 10) / 10;
}

function computeCurveSamples(norm: NormalizedRiggingShape, verticalBase: boolean) {
  const bays = Math.max(2, Math.min(32, Math.round(norm.bays)));
  const samples = [];
  for (let i = 0; i <= bays; i++) {
    const t = i / bays;
    const s = sampleRiggingCurve(norm, t, 0, verticalBase);
    samples.push({ t, ...s });
  }
  return samples;
}

function buildTrussSegments3D(
  norm: NormalizedRiggingShape,
  verticalBase: boolean
): { segments: Array<{ a: Vec3; b: Vec3; kind: Segment2D['kind'] }>; min: Vec3; max: Vec3 } {
  const samples = computeCurveSamples(norm, verticalBase);
  const segs: Array<{ a: Vec3; b: Vec3; kind: Segment2D['kind'] }> = [];
  const min: Vec3 = { x: Infinity, y: Infinity, z: Infinity };
  const max: Vec3 = { x: -Infinity, y: -Infinity, z: -Infinity };

  const record = (p: Vec3) => {
    if (p.x < min.x) min.x = p.x;
    if (p.y < min.y) min.y = p.y;
    if (p.z < min.z) min.z = p.z;
    if (p.x > max.x) max.x = p.x;
    if (p.y > max.y) max.y = p.y;
    if (p.z > max.z) max.z = p.z;
  };

  const toPt = (s: ReturnType<typeof sampleRiggingCurve>, u: number, v: number): Vec3 => {
    const p = {
      x: s.pos.x + s.normal.x * u + s.binormal.x * v,
      y: s.pos.y + s.normal.y * u + s.binormal.y * v,
      z: s.pos.z + s.normal.z * u + s.binormal.z * v,
    };
    record(p);
    return p;
  };

  const rings = samples.map((s) => {
    const offs = getCrossOffsets(norm.profile, s.halfWidth);
    return offs.map(([u, v]) => toPt(s, u, v));
  });

  // Centerline curve
  for (let i = 0; i < samples.length - 1; i++) {
    const a = { x: samples[i].pos.x, y: samples[i].pos.y, z: samples[i].pos.z };
    const b = { x: samples[i + 1].pos.x, y: samples[i + 1].pos.y, z: samples[i + 1].pos.z };
    record(a);
    record(b);
    segs.push({ a, b, kind: 'center' });
  }

  // Main chords + cross rungs + alternating diagonal bracing
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    const isEnd = i === 0 || i === rings.length - 1;
    const rungKind: Segment2D['kind'] = isEnd ? 'spigot' : 'rung';

    // Perimeter rungs on each ring
    if (norm.profile === 'ladder') {
      segs.push({ a: r[0], b: r[1], kind: rungKind });
    } else if (norm.profile === 'heavy') {
      // Outer square perimeter
      for (let c = 0; c < 4; c++) {
        segs.push({ a: r[c], b: r[(c + 1) % 4], kind: rungKind });
      }
      segs.push({ a: r[4], b: r[5], kind: 'rung' });
    } else {
      for (let c = 0; c < r.length; c++) {
        segs.push({ a: r[c], b: r[(c + 1) % r.length], kind: rungKind });
      }
    }

    if (i < rings.length - 1) {
      const rn = rings[i + 1];
      for (let c = 0; c < r.length; c++) {
        segs.push({ a: r[c], b: rn[c], kind: 'chord' });
      }
      if (norm.profile === 'ladder') {
        segs.push(
          i % 2 === 0
            ? { a: r[0], b: rn[1], kind: 'brace' }
            : { a: r[1], b: rn[0], kind: 'brace' }
        );
      } else {
        const count = norm.profile === 'heavy' ? 4 : r.length;
        for (let c = 0; c < count; c++) {
          const nextC = (c + 1) % count;
          segs.push(
            (i + c) % 2 === 0
              ? { a: r[c], b: rn[nextC], kind: 'brace' }
              : { a: r[nextC], b: rn[c], kind: 'brace' }
          );
        }
      }
    }
  }

  return { segments: segs, min, max };
}

type ProjectionPlane = 'front' | 'top' | 'side' | 'orbit';
type DragHandleKind = 'start' | 'end' | 'arch' | 'bend' | 'wave' | 'orbit' | 'pan';

interface ViewportCanvasProps {
  plane: ProjectionPlane;
  norm: NormalizedRiggingShape;
  verticalBase: boolean;
  zoom: number;
  pan: { x: number; y: number };
  orbitYaw: number;
  orbitPitch: number;
  gridSnap: boolean;
  compact?: boolean;
  onPatch: (patch: Partial<RiggingShapeParams>, commitHistory?: boolean) => void;
  onOrbitChange: (yaw: number, pitch: number) => void;
  onPanChange: (pan: { x: number; y: number }) => void;
  onZoomChange: (zoom: number) => void;
  onStartDrag: () => void;
}

const DraftingViewport: React.FC<ViewportCanvasProps> = ({
  plane,
  norm,
  verticalBase,
  zoom,
  pan,
  orbitYaw,
  orbitPitch,
  gridSnap,
  compact = false,
  onPatch,
  onOrbitChange,
  onPanChange,
  onZoomChange,
  onStartDrag,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    kind: DragHandleKind;
    startClientX: number;
    startClientY: number;
    startNorm: NormalizedRiggingShape;
    startPan: { x: number; y: number };
    startYaw: number;
    startPitch: number;
    worldPerPx: number;
  } | null>(null);

  const width = compact ? 520 : 960;
  const height = compact ? 320 : 540;

  const { segments, min, max } = useMemo(
    () => buildTrussSegments3D(norm, verticalBase),
    [norm, verticalBase]
  );

  const center = useMemo<Vec3>(
    () => ({
      x: (min.x + max.x) * 0.5,
      y: (min.y + max.y) * 0.5,
      z: (min.z + max.z) * 0.5,
    }),
    [min, max]
  );

  const cosY = Math.cos(orbitYaw);
  const sinY = Math.sin(orbitYaw);
  const cosP = Math.cos(orbitPitch);
  const sinP = Math.sin(orbitPitch);

  const project3D = useCallback(
    (p: Vec3): { u: number; v: number; d: number } => {
      const dx = p.x - center.x;
      const dy = p.y - center.y;
      const dz = p.z - center.z;
      if (plane === 'front') return { u: dx, v: -dy, d: dz };
      if (plane === 'top') return { u: dx, v: dz, d: -dy };
      if (plane === 'side') return { u: dz, v: -dy, d: dx };
      // Orbit isometric-perspective
      const rx = dx * cosY - dz * sinY;
      const rz = dx * sinY + dz * cosY;
      const ry = dy * cosP - rz * sinP;
      const depth = dy * sinP + rz * cosP;
      const persp = 1 / (1 + depth * 0.032);
      return { u: rx * persp, v: -ry * persp, d: depth };
    },
    [plane, center, cosY, sinY, cosP, sinP]
  );

  const fitScale = useMemo(() => {
    const spanX = Math.max(2.2, max.x - min.x);
    const spanY = Math.max(1.8, max.y - min.y);
    const spanZ = Math.max(1.8, max.z - min.z);
    const padX = width * 0.72;
    const padY = height * 0.66;
    if (plane === 'front') return Math.min(padX / spanX, padY / spanY);
    if (plane === 'top') return Math.min(padX / spanX, padY / spanZ);
    if (plane === 'side') return Math.min(padX / spanZ, padY / spanY);
    const diag = Math.max(3.2, Math.hypot(spanX, spanY, spanZ) * 0.85);
    return Math.min(padX / diag, padY / (diag * 0.72));
  }, [plane, min, max, width, height]);

  const pxPerMeter = fitScale * zoom;
  const cx = width * 0.5 + pan.x;
  const cy = height * 0.5 + pan.y;

  const toScreen = useCallback(
    (p: Vec3) => {
      const pr = project3D(p);
      return { x: cx + pr.u * pxPerMeter, y: cy + pr.v * pxPerMeter, d: pr.d };
    },
    [project3D, cx, cy, pxPerMeter]
  );

  const projectedSegs = useMemo<Segment2D[]>(() => {
    const list = segments.map((s) => {
      const a = toScreen(s.a);
      const b = toScreen(s.b);
      return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, depth: (a.d + b.d) * 0.5, kind: s.kind };
    });
    if (plane === 'orbit') {
      list.sort((a, b) => a.depth - b.depth);
    }
    return list;
  }, [segments, toScreen, plane]);

  // Interactive Photoshop-style control handle world points
  const handles = useMemo(() => {
    const sStart = sampleRiggingCurve(norm, 0, 0, verticalBase);
    const sWave = sampleRiggingCurve(norm, 0.25, 0, verticalBase);
    const sMid = sampleRiggingCurve(norm, 0.5, 0, verticalBase);
    const sEnd = sampleRiggingCurve(norm, 1, 0, verticalBase);
    return {
      start: toScreen(sStart.pos),
      wave: toScreen(sWave.pos),
      mid: toScreen(sMid.pos),
      end: toScreen(sEnd.pos),
    };
  }, [norm, verticalBase, toScreen]);

  const beginDrag = (kind: DragHandleKind, e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const rect = svgRef.current?.getBoundingClientRect();
    const scaleX = rect ? width / Math.max(1, rect.width) : 1;
    const worldPerPx = scaleX / Math.max(8, pxPerMeter);
    if (kind !== 'orbit' && kind !== 'pan') onStartDrag();
    dragRef.current = {
      kind,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startNorm: { ...norm },
      startPan: { ...pan },
      startYaw: orbitYaw,
      startPitch: orbitPitch,
      worldPerPx,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dxPx = e.clientX - d.startClientX;
    const dyPx = e.clientY - d.startClientY;
    const dxM = dxPx * d.worldPerPx;
    const dyM = dyPx * d.worldPerPx;
    const snap = (v: number, step: number) => (gridSnap ? Math.round(v / step) * step : Math.round(v * 20) / 20);

    if (d.kind === 'orbit') {
      const nextYaw = d.startYaw + dxPx * 0.011;
      const nextPitch = Math.max(-1.25, Math.min(1.25, d.startPitch + dyPx * 0.009));
      onOrbitChange(nextYaw, nextPitch);
      return;
    }

    if (d.kind === 'pan') {
      onPanChange({ x: d.startPan.x + dxPx, y: d.startPan.y + dyPx });
      return;
    }

    if (d.kind === 'start' || d.kind === 'end') {
      const sign = d.kind === 'end' ? 1 : -1;
      const deltaLen = verticalBase ? -dyM * sign * 2 : dxM * sign * 2;
      const rawLen = d.startNorm.length + deltaLen;
      const clamped = Math.max(
        RIGGING_SHAPE_LIMITS.length.min,
        Math.min(RIGGING_SHAPE_LIMITS.length.max, snap(rawLen, 0.5))
      );
      onPatch({ length: clamped });
      return;
    }

    if (d.kind === 'arch') {
      const delta = verticalBase ? dxM * 1.1 : -dyM * 1.15;
      const signedDelta = d.startNorm.flipY ? -delta : delta;
      const raw = d.startNorm.archHeight + signedDelta;
      const clamped = Math.max(
        RIGGING_SHAPE_LIMITS.archHeight.min,
        Math.min(RIGGING_SHAPE_LIMITS.archHeight.max, snap(raw, 0.25))
      );
      onPatch({ archHeight: clamped });
      return;
    }

    if (d.kind === 'bend') {
      const rawDeg = d.startNorm.bendDeg + dyM * 24;
      const clamped = Math.max(
        RIGGING_SHAPE_LIMITS.bendDeg.min,
        Math.min(RIGGING_SHAPE_LIMITS.bendDeg.max, Math.round(rawDeg / (gridSnap ? 5 : 1)) * (gridSnap ? 5 : 1))
      );
      onPatch({ bendDeg: clamped });
      return;
    }

    if (d.kind === 'wave') {
      const delta = plane === 'top' ? dyM * 1.25 : -dyM * 1.25;
      const raw = d.startNorm.sCurve + delta;
      const clamped = Math.max(
        RIGGING_SHAPE_LIMITS.sCurve.min,
        Math.min(RIGGING_SHAPE_LIMITS.sCurve.max, snap(raw, 0.25))
      );
      onPatch({ sCurve: clamped });
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    onZoomChange(Math.max(0.45, Math.min(3.5, Number((zoom * factor).toFixed(2)))));
  };

  // Grid lines scaled cleanly in meters
  const gridSpacingPx = Math.max(24, pxPerMeter * (pxPerMeter < 48 ? 2 : 1));
  const majorLines = [];
  if (plane !== 'orbit') {
    const startX = ((cx % gridSpacingPx) + gridSpacingPx) % gridSpacingPx;
    for (let x = startX; x < width; x += gridSpacingPx) {
      majorLines.push(<line key={`vx-${x}`} x1={x} y1={0} x2={x} y2={height} stroke="#1e293b" strokeWidth="1" />);
    }
    const startY = ((cy % gridSpacingPx) + gridSpacingPx) % gridSpacingPx;
    for (let y = startY; y < height; y += gridSpacingPx) {
      majorLines.push(<line key={`hz-${y}`} x1={0} y1={y} x2={width} y2={y} stroke="#1e293b" strokeWidth="1" />);
    }
  }

  const label = compact
    ? plane === 'front'
      ? 'FRONT'
      : plane === 'top'
      ? 'TOP'
      : plane === 'side'
      ? 'SIDE'
      : '3D LIVE'
    : plane === 'front'
    ? 'FRONT (X / Y) — Drag anchors: Length, Arch & S-Wave'
    : plane === 'top'
    ? 'TOP PLAN (X / Z) — Drag anchors: Length, Curve° & S-Wave'
    : plane === 'side'
    ? 'SIDE PROFILE (Z / Y)'
    : '3D ORBIT — Drag anywhere to spin';

  const axisBadgeColor =
    plane === 'front'
      ? 'text-sky-300 border-sky-500/40 bg-sky-950/70'
      : plane === 'top'
      ? 'text-amber-300 border-amber-500/40 bg-amber-950/70'
      : plane === 'side'
      ? 'text-emerald-300 border-emerald-500/40 bg-emerald-950/70'
      : 'text-violet-300 border-violet-500/40 bg-violet-950/70';

  const canDragArch = plane === 'front' || plane === 'side';
  const canDragBend = plane === 'top';
  const canDragLen = plane === 'front' || plane === 'top';
  const canDragWave = plane === 'front' || plane === 'top';

  return (
    <div className="relative w-full h-full rounded-xl overflow-hidden border border-slate-700/80 !bg-[#070b14] select-none">
      {/* Top-left view label */}
      <div
        className={`absolute ${
          compact ? 'top-1.5 left-1.5 px-1.5 py-0.5 text-[8.5px] sm:text-[9.5px]' : 'top-2.5 left-2.5 px-2 py-0.5 text-[10px]'
        } z-10 rounded border font-bold tracking-wide pointer-events-none ${axisBadgeColor}`}
      >
        {label}
      </div>

      {/* Bottom-left scale legend */}
      <div
        className={`absolute bottom-1.5 left-2 z-10 items-center gap-1.5 text-[8.5px] sm:text-[9px] font-mono-tabular text-slate-400 pointer-events-none ${
          compact ? 'hidden sm:flex' : 'flex'
        }`}
      >
        <span>{Math.round(zoom * 100)}%</span>
        <span>•</span>
        <span>{pxPerMeter < 48 ? '2m' : '1m'} grid</span>
        {gridSnap && (
          <>
            <span>•</span>
            <span className="text-sky-400 font-bold">SNAP ON</span>
          </>
        )}
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className={`w-full h-full block touch-none ${plane === 'orbit' ? 'cursor-grab active:cursor-grabbing' : 'cursor-move'}`}
        onPointerDown={(e) => beginDrag(plane === 'orbit' ? 'orbit' : 'pan', e)}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
      >
        {/* Background drafting grid */}
        {majorLines}

        {/* Origin crosshairs */}
        {plane !== 'orbit' && (
          <>
            <line x1={0} y1={cy} x2={width} y2={cy} stroke="#334155" strokeWidth="1.2" strokeDasharray="6 4" />
            <line x1={cx} y1={0} x2={cx} y2={height} stroke="#334155" strokeWidth="1.2" strokeDasharray="6 4" />
          </>
        )}

        {/* Control guide tangent lines (Photoshop path style) */}
        {plane !== 'orbit' && (
          <g stroke="#38bdf8" strokeOpacity="0.32" strokeWidth="1.2" strokeDasharray="4 4">
            <line x1={handles.start.x} y1={handles.start.y} x2={handles.wave.x} y2={handles.wave.y} />
            <line x1={handles.wave.x} y1={handles.wave.y} x2={handles.mid.x} y2={handles.mid.y} />
            <line x1={handles.mid.x} y1={handles.mid.y} x2={handles.end.x} y2={handles.end.y} />
          </g>
        )}

        {/* Truss wireframe */}
        {projectedSegs.map((s, idx) => {
          let stroke = '#94a3b8';
          let sw = compact ? 1.1 : 1.5;
          let dash: string | undefined;
          let opacity = 0.85;
          if (s.kind === 'chord') {
            stroke = '#e2e8f0';
            sw = compact ? 2.1 : 2.8;
            opacity = 0.98;
          } else if (s.kind === 'spigot') {
            stroke = '#f59e0b';
            sw = compact ? 2.2 : 2.8;
            opacity = 1;
          } else if (s.kind === 'brace') {
            stroke = '#64748b';
            sw = compact ? 0.9 : 1.15;
            opacity = 0.72;
          } else if (s.kind === 'rung') {
            stroke = '#94a3b8';
            sw = compact ? 1.1 : 1.4;
            opacity = 0.85;
          } else if (s.kind === 'center') {
            stroke = plane === 'top' ? '#f59e0b' : '#38bdf8';
            sw = compact ? 1.3 : 1.7;
            dash = '6 4';
            opacity = 0.85;
          }
          return (
            <line
              key={idx}
              x1={s.x1}
              y1={s.y1}
              x2={s.x2}
              y2={s.y2}
              stroke={stroke}
              strokeWidth={sw}
              strokeOpacity={opacity}
              strokeDasharray={dash}
              strokeLinecap="round"
            />
          );
        })}

        {/* Draggable Photoshop-style Anchor Handles */}
        {plane !== 'orbit' && (
          <g>
            {/* End / Start length diamonds */}
            {canDragLen && (
              <>
                <g
                  data-testid={`studio-handle-start-${plane}`}
                  transform={`translate(${handles.start.x}, ${handles.start.y})`}
                  className="cursor-ew-resize"
                  onPointerDown={(e) => beginDrag('start', e)}
                >
                  <circle r="15" fill="transparent" />
                  <rect
                    x="-7"
                    y="-7"
                    width="14"
                    height="14"
                    transform="rotate(45)"
                    fill="#f59e0b"
                    stroke="#0f172a"
                    strokeWidth="2"
                  />
                  <text
                    y="-15"
                    textAnchor="middle"
                    fill="#fcd34d"
                    fontSize="10.5"
                    fontWeight="700"
                    style={{ paintOrder: 'stroke', stroke: '#070b14', strokeWidth: 4, strokeLinejoin: 'round' }}
                  >
                    A
                  </text>
                </g>

                <g
                  data-testid={`studio-handle-end-${plane}`}
                  transform={`translate(${handles.end.x}, ${handles.end.y})`}
                  className="cursor-ew-resize"
                  onPointerDown={(e) => beginDrag('end', e)}
                >
                  <circle r="15" fill="transparent" />
                  <rect
                    x="-7"
                    y="-7"
                    width="14"
                    height="14"
                    transform="rotate(45)"
                    fill="#f59e0b"
                    stroke="#0f172a"
                    strokeWidth="2"
                  />
                  <text
                    y="-15"
                    textAnchor="middle"
                    fill="#fcd34d"
                    fontSize="10.5"
                    fontWeight="700"
                    style={{ paintOrder: 'stroke', stroke: '#070b14', strokeWidth: 4, strokeLinejoin: 'round' }}
                  >
                    B · {norm.length.toFixed(1)}m
                  </text>
                </g>
              </>
            )}

            {/* Mid Curve handle (Arch Rise in Front/Side, Bend Deg in Top) */}
            {(canDragArch || canDragBend) && (
              <g
                data-testid={`studio-handle-mid-${plane}`}
                transform={`translate(${handles.mid.x}, ${handles.mid.y})`}
                className="cursor-ns-resize"
                onPointerDown={(e) => beginDrag(canDragBend ? 'bend' : 'arch', e)}
              >
                <circle r="18" fill={canDragBend ? '#f59e0b' : '#38bdf8'} fillOpacity="0.18" />
                <circle
                  r="8.5"
                  fill={canDragBend ? '#f59e0b' : '#38bdf8'}
                  stroke="#0f172a"
                  strokeWidth="2.2"
                />
                <circle r="2.8" fill="#ffffff" />
                <text
                  y="-17"
                  textAnchor="middle"
                  fill={canDragBend ? '#fde68a' : '#bae6fd'}
                  fontSize="10.5"
                  fontWeight="700"
                  style={{ paintOrder: 'stroke', stroke: '#070b14', strokeWidth: 4.5, strokeLinejoin: 'round' }}
                >
                  {canDragBend ? `Curve ${norm.bendDeg}°` : `Arch ${norm.archHeight.toFixed(1)}m`}
                </text>
              </g>
            )}

            {/* S-Wave amplitude handle */}
            {canDragWave && (
              <g
                data-testid={`studio-handle-wave-${plane}`}
                transform={`translate(${handles.wave.x}, ${handles.wave.y})`}
                className="cursor-ns-resize"
                onPointerDown={(e) => beginDrag('wave', e)}
              >
                <circle r="15" fill="#8b5cf6" fillOpacity="0.18" />
                <circle r="7" fill="#a78bfa" stroke="#0f172a" strokeWidth="2" />
                <text
                  y="22"
                  textAnchor="middle"
                  fill="#ddd6fe"
                  fontSize="10"
                  fontWeight="700"
                  style={{ paintOrder: 'stroke', stroke: '#070b14', strokeWidth: 4, strokeLinejoin: 'round' }}
                >
                  S-Wave {norm.sCurve.toFixed(1)}m
                </text>
              </g>
            )}
          </g>
        )}
      </svg>
    </div>
  );
};

interface ModalSliderProps {
  id: string;
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step: number;
  accentHex: string;
  onChange: (v: number) => void;
  onStartDrag: () => void;
}

const ModalSlider: React.FC<ModalSliderProps> = ({
  id,
  label,
  value,
  unit,
  min,
  max,
  step,
  accentHex,
  onChange,
  onStartDrag,
}) => (
  <label htmlFor={id} className="flex flex-col gap-2 cursor-pointer">
    <div className="flex items-center justify-between text-[11px] leading-none">
      <span className="font-semibold text-slate-300">{label}</span>
      <span className="font-mono-tabular font-bold" style={{ color: accentHex }}>
        {Number.isInteger(step) ? Math.round(value) : value.toFixed(step < 0.1 ? 2 : 1)}
        {unit}
      </span>
    </div>
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onPointerDown={onStartDrag}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full h-1.5 cursor-pointer accent-sky-500"
    />
  </label>
);

export const TrussStudioModal: React.FC<TrussStudioModalProps> = ({
  open,
  trussType,
  fallbackLen = 4,
  initialShape,
  selectedCount = 0,
  mode,
  onClose,
  onApplySelected,
  onTakeAndSnap,
}) => {
  const [activeType, setActiveType] = useState<BlockType>(trussType);
  const [draft, setDraft] = useState<RiggingShapeParams | undefined>(initialShape);
  const [history, setHistory] = useState<Array<RiggingShapeParams | undefined>>([]);
  const [viewMode, setViewMode] = useState<TrussStudioViewMode>('quad');
  const [showPip3D, setShowPip3D] = useState(true);
  const [gridSnap, setGridSnap] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [orbitYaw, setOrbitYaw] = useState(0.58);
  const [orbitPitch, setOrbitPitch] = useState(0.32);

  useEffect(() => {
    if (open) {
      setActiveType(trussType);
      setDraft(initialShape ? { ...initialShape } : undefined);
      setHistory([]);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setViewMode('orbit');
        setShowPip3D(false);
      } else {
        setViewMode('quad');
        setShowPip3D(true);
      }
    }
  }, [open, trussType, initialShape]);

  // Escape closes studio cleanly
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const isLinear = isLinearShapableTruss(activeType);
  const verticalBase = activeType === 'truss_vertical';
  const norm = useMemo(
    () => normalizeRiggingShape(draft, activeType, fallbackLen),
    [draft, activeType, fallbackLen]
  );

  const pushHistory = useCallback(() => {
    setHistory((prev) => [...prev.slice(-19), draft ? { ...draft } : undefined]);
  }, [draft]);

  const applyPatch = useCallback(
    (patch: Partial<RiggingShapeParams>, recordHistory = false) => {
      if (recordHistory) {
        setHistory((prev) => [...prev.slice(-19), draft ? { ...draft } : undefined]);
      }
      setDraft((prev) => {
        const base = normalizeRiggingShape(prev, activeType, fallbackLen);
        const merged: RiggingShapeParams = { ...base, ...patch };
        // Auto-scale brace bays smoothly whenever length changes without explicit manual bay override
        if (patch.bays === undefined && patch.length !== undefined) {
          merged.bays = Math.max(
            RIGGING_SHAPE_LIMITS.bays.min,
            Math.min(RIGGING_SHAPE_LIMITS.bays.max, Math.round(patch.length * 2))
          );
        }
        return compactRiggingShape(merged, activeType, fallbackLen);
      });
    },
    [activeType, fallbackLen, draft]
  );

  const handleUndo = () => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setDraft(last);
      return prev.slice(0, -1);
    });
  };

  const handleReset = () => {
    pushHistory();
    setDraft(undefined);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  if (!open) return null;

  const weightKg = estimateTrussWeightKg(norm);
  const canApplySelected = mode === 'selected' || selectedCount > 0;
  const compactedOut = compactRiggingShape(draft, activeType, fallbackLen);

  return (
    <div
      data-testid="truss-studio-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Fullscreen Truss Rigging Studio"
      className="fixed inset-0 z-[80] flex flex-col !bg-[#05080f] text-slate-100"
    >
      {/* Top Studio Toolbar (Compact single-line buttons on mobile & desktop) */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 px-2.5 sm:px-4 py-2 border-b border-slate-800 !bg-[#0a101d] shrink-0">
        {/* Row 1 on mobile: Brand + stats + Close */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg !bg-[#0284c7] flex items-center justify-center shrink-0">
              <Spline className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="text-[13px] sm:text-sm font-bold text-white truncate">
                  Truss Sculpt Studio
                </h2>
                <span className="hidden sm:inline-block px-1.5 py-0.5 rounded !bg-[#1e293b] border border-slate-700 text-[10px] font-mono-tabular font-bold text-sky-300 shrink-0">
                  {RIGGING_PROFILES.find((p) => p.id === norm.profile)?.short ?? norm.profile}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[9.5px] sm:text-[10px] font-mono-tabular text-slate-400 whitespace-nowrap">
                <span>{norm.length.toFixed(1)}m</span>
                <span>•</span>
                <span>{norm.bays} bays</span>
                <span>•</span>
                <span className="text-amber-300">{weightKg} kg</span>
                <span className="hidden sm:inline">•</span>
                <span className="hidden sm:inline">Twist {norm.twistDeg}°</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            data-testid="studio-close-btn"
            onClick={onClose}
            aria-label="Close Truss Studio"
            className="lg:hidden p-1.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* View Mode Switcher */}
        <div className="flex items-center justify-between lg:justify-center gap-1.5 min-w-0 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg border border-slate-700 !bg-[#0f172a] shrink-0">
            {(
              [
                { id: 'front', label: 'Front' },
                { id: 'top', label: 'Top' },
                { id: 'orbit', label: '3D' },
                { id: 'quad', label: 'Quad' },
              ] as Array<{ id: TrussStudioViewMode; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`studio-view-${tab.id}`}
                onClick={() => setViewMode(tab.id)}
                className={`px-2 sm:px-2.5 py-1 rounded-md text-[10.5px] sm:text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === tab.id
                    ? '!bg-[#0284c7] !text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {viewMode !== 'orbit' && viewMode !== 'quad' && (
            <button
              type="button"
              data-testid="studio-toggle-pip-btn"
              onClick={() => setShowPip3D((v) => !v)}
              title="Toggle live 3D preview screen"
              className={`px-2 py-1 rounded-lg border text-[10.5px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                showPip3D
                  ? '!bg-[#1e1b4b] !border-violet-500 !text-violet-200'
                  : 'border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <Monitor className="w-3.5 h-3.5 shrink-0" />
              <span>3D Screen</span>
            </button>
          )}
        </div>

        {/* Utility + Primary Actions (single crisp row, never wraps vertically) */}
        <div className="flex items-center justify-between lg:justify-end gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setGridSnap((v) => !v)}
              title="Toggle 0.25m/5° CAD Grid Snap"
              className={`p-1.5 sm:px-2 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0 ${
                gridSnap
                  ? '!bg-[#0c4a6e] !border-[#0284c7] !text-sky-200'
                  : 'border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <Grid3x3 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Snap</span>
            </button>

            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out"
              className="p-1.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in"
              className="p-1.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleUndo}
              disabled={history.length === 0}
              aria-label="Undo shape edit"
              className="p-1.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 cursor-pointer shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleReset}
              title="Reset truss to straight default"
              className="p-1.5 sm:px-2 rounded-lg border border-slate-700 text-[11px] font-bold text-rose-300 hover:bg-rose-950/50 cursor-pointer flex items-center gap-1 shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {canApplySelected && (
              <button
                type="button"
                data-testid="studio-apply-selected-btn"
                onClick={() => {
                  onApplySelected(compactedOut);
                  onClose();
                }}
                className="px-2.5 sm:px-3 py-1.5 rounded-lg !bg-[#059669] hover:!bg-[#047857] !text-white text-[11px] sm:text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>Apply{selectedCount > 1 ? ` (${selectedCount})` : ''}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="studio-take-snap-btn"
              onClick={() => {
                onTakeAndSnap(compactedOut, activeType);
                onClose();
              }}
              className="px-2.5 sm:px-3.5 py-1.5 rounded-lg !bg-[#f59e0b] hover:!bg-[#d97706] !text-slate-950 text-[11px] sm:text-xs font-extrabold flex items-center gap-1 sm:gap-1.5 cursor-pointer shadow-lg shadow-amber-500/20 whitespace-nowrap shrink-0"
            >
              <Magnet className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Snap on Stage</span>
              <span className="hidden sm:inline">Take & Snap on Stage</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Truss Studio"
              className="hidden lg:flex p-1.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Drafting Body + Inspector (Pinned visible preview screen on mobile, left full canvas on desktop) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* Live Preview Screen Area */}
        <div
          data-testid="studio-live-preview-screen"
          className="relative shrink-0 h-[38dvh] min-h-[230px] max-h-[340px] lg:h-auto lg:min-h-0 lg:max-h-none lg:flex-1 p-2 sm:p-3 flex flex-col gap-2 !bg-[#05080f]"
        >
          {viewMode === 'quad' ? (
            <div className="flex-1 min-h-0 grid grid-cols-2 grid-rows-2 gap-1.5 sm:gap-2.5">
              <DraftingViewport
                plane="front"
                norm={norm}
                verticalBase={verticalBase}
                zoom={zoom}
                pan={pan}
                orbitYaw={orbitYaw}
                orbitPitch={orbitPitch}
                gridSnap={gridSnap}
                compact
                onPatch={applyPatch}
                onOrbitChange={(y, p) => {
                  setOrbitYaw(y);
                  setOrbitPitch(p);
                }}
                onPanChange={setPan}
                onZoomChange={setZoom}
                onStartDrag={pushHistory}
              />
              <DraftingViewport
                plane="top"
                norm={norm}
                verticalBase={verticalBase}
                zoom={zoom}
                pan={pan}
                orbitYaw={orbitYaw}
                orbitPitch={orbitPitch}
                gridSnap={gridSnap}
                compact
                onPatch={applyPatch}
                onOrbitChange={(y, p) => {
                  setOrbitYaw(y);
                  setOrbitPitch(p);
                }}
                onPanChange={setPan}
                onZoomChange={setZoom}
                onStartDrag={pushHistory}
              />
              <DraftingViewport
                plane="side"
                norm={norm}
                verticalBase={verticalBase}
                zoom={zoom}
                pan={pan}
                orbitYaw={orbitYaw}
                orbitPitch={orbitPitch}
                gridSnap={gridSnap}
                compact
                onPatch={applyPatch}
                onOrbitChange={(y, p) => {
                  setOrbitYaw(y);
                  setOrbitPitch(p);
                }}
                onPanChange={setPan}
                onZoomChange={setZoom}
                onStartDrag={pushHistory}
              />
              <DraftingViewport
                plane="orbit"
                norm={norm}
                verticalBase={verticalBase}
                zoom={zoom}
                pan={pan}
                orbitYaw={orbitYaw}
                orbitPitch={orbitPitch}
                gridSnap={gridSnap}
                compact
                onPatch={applyPatch}
                onOrbitChange={(y, p) => {
                  setOrbitYaw(y);
                  setOrbitPitch(p);
                }}
                onPanChange={setPan}
                onZoomChange={setZoom}
                onStartDrag={pushHistory}
              />
            </div>
          ) : (
            <div className="relative flex-1 min-h-0">
              <DraftingViewport
                plane={viewMode}
                norm={norm}
                verticalBase={verticalBase}
                zoom={zoom}
                pan={pan}
                orbitYaw={orbitYaw}
                orbitPitch={orbitPitch}
                gridSnap={gridSnap}
                onPatch={applyPatch}
                onOrbitChange={(y, p) => {
                  setOrbitYaw(y);
                  setOrbitPitch(p);
                }}
                onPanChange={setPan}
                onZoomChange={setZoom}
                onStartDrag={pushHistory}
              />

              {/* Dedicated Live 3D Orbit Picture-in-Picture Monitor Screen */}
              {viewMode !== 'orbit' && showPip3D && (
                <div
                  data-testid="studio-pip-3d-screen"
                  className="absolute bottom-2 right-2 sm:bottom-3 sm:right-3 z-20 w-[148px] h-[102px] sm:w-[235px] sm:h-[155px] rounded-xl border border-violet-500/60 shadow-2xl shadow-black/70 overflow-hidden !bg-[#070b14]"
                >
                  <button
                    type="button"
                    onClick={() => setShowPip3D(false)}
                    aria-label="Hide 3D preview screen"
                    className="absolute top-1.5 right-1.5 z-30 p-0.5 rounded bg-slate-900/85 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                  <DraftingViewport
                    plane="orbit"
                    norm={norm}
                    verticalBase={verticalBase}
                    zoom={1}
                    pan={{ x: 0, y: 0 }}
                    orbitYaw={orbitYaw}
                    orbitPitch={orbitPitch}
                    gridSnap={gridSnap}
                    compact
                    onPatch={applyPatch}
                    onOrbitChange={(y, p) => {
                      setOrbitYaw(y);
                      setOrbitPitch(p);
                    }}
                    onPanChange={() => undefined}
                    onZoomChange={() => undefined}
                    onStartDrag={pushHistory}
                  />
                </div>
              )}
            </div>
          )}

          {/* Subtle Workflow Hint Strip (hidden on narrow mobile so preview stays huge) */}
          <div className="hidden sm:flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-slate-800 !bg-[#0a101d] text-[10.5px] text-slate-400">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <Move className="w-3 h-3 text-amber-400" />
                Drag <strong className="text-amber-300">A/B</strong> for length
              </span>
              <span className="flex items-center gap-1">
                <Box className="w-3 h-3 text-sky-400" />
                Drag <strong className="text-sky-300">Center</strong> for Arch / Curve°
              </span>
              <span className="flex items-center gap-1">
                <Spline className="w-3 h-3 text-violet-400" />
                Drag <strong className="text-violet-300">S-Wave</strong> for double bend
              </span>
            </div>
            <span className="text-emerald-300 font-semibold">
              Lights, lasers & scenic props auto-tilt along this curve when placed
            </span>
          </div>
        </div>

        {/* Scrollable Parametric Inspector Dock (always scrolls cleanly below pinned screen on mobile) */}
        <aside className="flex-1 min-h-0 lg:flex-none lg:w-[290px] lg:shrink-0 border-t lg:border-t-0 lg:border-l border-slate-800 !bg-[#0a101d] overflow-y-auto p-3 sm:p-3.5 pb-6 flex flex-col gap-3.5">
          {/* Quick Shapes / Presets */}
          <div className="flex flex-col gap-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Shape Presets
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {RIGGING_SHAPE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`studio-preset-${preset.id}`}
                  onClick={() => {
                    if (preset.id === 'straight') handleReset();
                    else applyPatch(preset.shape, true);
                  }}
                  className="py-1.5 px-1 rounded-lg border border-slate-700 !bg-[#111827] hover:!bg-[#0c4a6e] hover:border-sky-500 text-[10px] font-bold text-slate-200 cursor-pointer transition-colors truncate"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Structural Truss Profile */}
          {isLinear && (
            <div className="flex flex-col gap-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Structural Profile
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {RIGGING_PROFILES.map((prof) => {
                  const selected = norm.profile === prof.id;
                  return (
                    <button
                      key={prof.id}
                      type="button"
                      data-testid={`studio-profile-${prof.id}`}
                      onClick={() => applyPatch({ profile: prof.id }, true)}
                      className={`py-1.5 px-2 rounded-lg border text-[10.5px] font-bold cursor-pointer transition-colors ${
                        selected
                          ? '!bg-[#0284c7] !border-[#38bdf8] !text-white'
                          : 'border-slate-700 !bg-[#111827] text-slate-300 hover:text-white hover:bg-slate-800'
                      }`}
                    >
                      {prof.short}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Core Shaping Sliders */}
          <div className="flex flex-col gap-2.5 pt-1 border-t border-slate-800">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Precision Geometry
            </div>

            {isLinear && (
              <ModalSlider
                id="studio-length"
                label={verticalBase ? 'Height' : 'Length'}
                value={norm.length}
                unit="m"
                min={RIGGING_SHAPE_LIMITS.length.min}
                max={RIGGING_SHAPE_LIMITS.length.max}
                step={RIGGING_SHAPE_LIMITS.length.step}
                accentHex="#38bdf8"
                onStartDrag={pushHistory}
                onChange={(length) => applyPatch({ length })}
              />
            )}

            <ModalSlider
              id="studio-arch"
              label={verticalBase ? 'Lean / Bow' : 'Arch Rise / Sag'}
              value={norm.archHeight}
              unit="m"
              min={RIGGING_SHAPE_LIMITS.archHeight.min}
              max={RIGGING_SHAPE_LIMITS.archHeight.max}
              step={RIGGING_SHAPE_LIMITS.archHeight.step}
              accentHex="#34d399"
              onStartDrag={pushHistory}
              onChange={(archHeight) => applyPatch({ archHeight })}
            />

            <ModalSlider
              id="studio-bend"
              label="Horizontal Curve"
              value={norm.bendDeg}
              unit="°"
              min={RIGGING_SHAPE_LIMITS.bendDeg.min}
              max={RIGGING_SHAPE_LIMITS.bendDeg.max}
              step={RIGGING_SHAPE_LIMITS.bendDeg.step}
              accentHex="#fbbf24"
              onStartDrag={pushHistory}
              onChange={(bendDeg) => applyPatch({ bendDeg })}
            />

            <ModalSlider
              id="studio-wave"
              label="S-Wave Amplitude"
              value={norm.sCurve}
              unit="m"
              min={RIGGING_SHAPE_LIMITS.sCurve.min}
              max={RIGGING_SHAPE_LIMITS.sCurve.max}
              step={RIGGING_SHAPE_LIMITS.sCurve.step}
              accentHex="#a78bfa"
              onStartDrag={pushHistory}
              onChange={(sCurve) => applyPatch({ sCurve })}
            />

            <ModalSlider
              id="studio-twist"
              label="Axial Twist"
              value={norm.twistDeg}
              unit="°"
              min={RIGGING_SHAPE_LIMITS.twistDeg.min}
              max={RIGGING_SHAPE_LIMITS.twistDeg.max}
              step={RIGGING_SHAPE_LIMITS.twistDeg.step}
              accentHex="#f472b6"
              onStartDrag={pushHistory}
              onChange={(twistDeg) => applyPatch({ twistDeg })}
            />

            {isLinear && (
              <>
                <ModalSlider
                  id="studio-section"
                  label="Section Width"
                  value={norm.sectionSize * 2}
                  unit="m"
                  min={RIGGING_SHAPE_LIMITS.sectionSize.min * 2}
                  max={RIGGING_SHAPE_LIMITS.sectionSize.max * 2}
                  step={RIGGING_SHAPE_LIMITS.sectionSize.step * 2}
                  accentHex="#cbd5e1"
                  onStartDrag={pushHistory}
                  onChange={(w) => applyPatch({ sectionSize: w * 0.5 })}
                />
                <ModalSlider
                  id="studio-taper"
                  label="End Taper"
                  value={norm.taper}
                  unit="×"
                  min={RIGGING_SHAPE_LIMITS.taper.min}
                  max={RIGGING_SHAPE_LIMITS.taper.max}
                  step={RIGGING_SHAPE_LIMITS.taper.step}
                  accentHex="#fb7185"
                  onStartDrag={pushHistory}
                  onChange={(taper) => applyPatch({ taper })}
                />
                <ModalSlider
                  id="studio-bays"
                  label="Brace Bays"
                  value={norm.bays}
                  unit=""
                  min={RIGGING_SHAPE_LIMITS.bays.min}
                  max={RIGGING_SHAPE_LIMITS.bays.max}
                  step={1}
                  accentHex="#22d3ee"
                  onStartDrag={pushHistory}
                  onChange={(bays) => applyPatch({ bays })}
                />
              </>
            )}

            {!isLinear && (
              <>
                <ModalSlider
                  id="studio-sx"
                  label="Width Scale X"
                  value={norm.scaleX}
                  unit="×"
                  min={RIGGING_SHAPE_LIMITS.scale.min}
                  max={RIGGING_SHAPE_LIMITS.scale.max}
                  step={RIGGING_SHAPE_LIMITS.scale.step}
                  accentHex="#fb7185"
                  onStartDrag={pushHistory}
                  onChange={(scaleX) => applyPatch({ scaleX })}
                />
                <ModalSlider
                  id="studio-sy"
                  label="Height Scale Y"
                  value={norm.scaleY}
                  unit="×"
                  min={RIGGING_SHAPE_LIMITS.scale.min}
                  max={RIGGING_SHAPE_LIMITS.scale.max}
                  step={RIGGING_SHAPE_LIMITS.scale.step}
                  accentHex="#34d399"
                  onStartDrag={pushHistory}
                  onChange={(scaleY) => applyPatch({ scaleY })}
                />
                <ModalSlider
                  id="studio-sz"
                  label="Depth Scale Z"
                  value={norm.scaleZ}
                  unit="×"
                  min={RIGGING_SHAPE_LIMITS.scale.min}
                  max={RIGGING_SHAPE_LIMITS.scale.max}
                  step={RIGGING_SHAPE_LIMITS.scale.step}
                  accentHex="#38bdf8"
                  onStartDrag={pushHistory}
                  onChange={(scaleZ) => applyPatch({ scaleZ })}
                />
              </>
            )}
          </div>

          {/* Flip Curve Button */}
          <button
            type="button"
            onClick={() => applyPatch({ flipY: !norm.flipY }, true)}
            className={`w-full py-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              norm.flipY
                ? '!bg-[#0284c7] !border-[#38bdf8] !text-white'
                : 'border-slate-700 !bg-[#111827] text-slate-200 hover:bg-slate-800'
            }`}
          >
            <FlipVertical2 className="w-3.5 h-3.5" />
            <span>{norm.flipY ? 'Curve Flipped (Inverted)' : 'Flip Curve ↑ / ↓'}</span>
          </button>

          {/* Compact hint */}
          <div className="mt-auto p-2.5 rounded-lg border border-sky-500/30 !bg-[#082f49]/40 text-[10.5px] leading-relaxed text-sky-200">
            Click <strong className="text-amber-300">Take & Snap on Stage</strong> to pick up this truss on your cursor and snap it straight onto existing towers or spans with the mouse.
          </div>
        </aside>
      </div>
    </div>
  );
};
