import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {
  BlockType,
  RiggingProfileId,
  RiggingShapeParams,
  VoxelBlock,
} from '../types/stage';

export interface RiggingShapePreset {
  id: string;
  label: string;
  shape: Partial<RiggingShapeParams>;
}

export const RIGGING_SHAPE_LIMITS = {
  length: { min: 0.5, max: 24, step: 0.5 },
  bendDeg: { min: -180, max: 180, step: 5 },
  archHeight: { min: -6, max: 8, step: 0.25 },
  sCurve: { min: -5, max: 5, step: 0.25 },
  twistDeg: { min: -360, max: 360, step: 5 },
  sectionSize: { min: 0.12, max: 0.68, step: 0.02 },
  taper: { min: 0.35, max: 1.8, step: 0.05 },
  bays: { min: 2, max: 32, step: 1 },
  scale: { min: 0.4, max: 3.0, step: 0.05 },
} as const;

export const RIGGING_PROFILES: Array<{ id: RiggingProfileId; label: string; short: string }> = [
  { id: 'box', label: 'Box F34 (4-Chord)', short: 'F34 Box' },
  { id: 'tri', label: 'Tri F33 (3-Chord)', short: 'F33 Tri' },
  { id: 'ladder', label: 'Ladder (2-Chord)', short: 'Ladder' },
  { id: 'heavy', label: 'Heavy HD (Double)', short: 'HD 52+' },
];

export const RIGGING_SHAPE_PRESETS: RiggingShapePreset[] = [
  {
    id: 'straight',
    label: 'Straight',
    shape: {
      bendDeg: 0,
      archHeight: 0,
      sCurve: 0,
      twistDeg: 0,
      taper: 1,
      flipY: false,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
    },
  },
  {
    id: 'arch_up',
    label: 'Arch ↑',
    shape: { length: 8, bendDeg: 0, archHeight: 2.5, sCurve: 0, twistDeg: 0, flipY: false },
  },
  {
    id: 'smile',
    label: 'Sag ↓',
    shape: { length: 8, bendDeg: 0, archHeight: -1.8, sCurve: 0, twistDeg: 0, flipY: false },
  },
  {
    id: 'curve_90',
    label: '90° Arc',
    shape: { length: 6, bendDeg: 90, archHeight: 0, sCurve: 0, twistDeg: 0, flipY: false },
  },
  {
    id: 'arc_180',
    label: '180° U',
    shape: { length: 8, bendDeg: 180, archHeight: 0, sCurve: 0, twistDeg: 0, flipY: false },
  },
  {
    id: 's_wave',
    label: 'S-Wave',
    shape: { length: 8, bendDeg: 0, archHeight: 0, sCurve: 1.5, twistDeg: 0, flipY: false },
  },
  {
    id: 'helix',
    label: 'Twist',
    shape: { length: 6, bendDeg: 0, archHeight: 1.25, sCurve: 0, twistDeg: 180, flipY: false },
  },
  {
    id: 'wing_fan',
    label: 'Wing',
    shape: {
      length: 6,
      bendDeg: 40,
      archHeight: 1.75,
      sCurve: 0,
      twistDeg: 0,
      taper: 0.55,
      flipY: false,
    },
  },
];

export interface NormalizedRiggingShape {
  length: number;
  bendDeg: number;
  archHeight: number;
  sCurve: number;
  twistDeg: number;
  sectionSize: number;
  taper: number;
  profile: RiggingProfileId;
  bays: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  flipY: boolean;
}

export interface CurveSample {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  binormal: THREE.Vector3;
  halfWidth: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function roundTo(v: number, step: number): number {
  return Math.round(v / step) * step;
}

export function isLinearShapableTruss(type: BlockType): boolean {
  return (
    type === 'truss_horizontal' ||
    type === 'truss_vertical' ||
    type === 'truss_tri_span' ||
    type === 'truss_ladder_bar' ||
    type === 'truss_heavy_spine'
  );
}

export function getDefaultProfileForTruss(type: BlockType): RiggingProfileId {
  switch (type) {
    case 'truss_tri_span':
      return 'tri';
    case 'truss_ladder_bar':
      return 'ladder';
    case 'truss_heavy_spine':
      return 'heavy';
    default:
      return 'box';
  }
}

export function getDefaultLengthForTruss(type: BlockType, trussLen?: number): number {
  if (type === 'truss_horizontal') return trussLen ?? 1;
  if (type === 'truss_vertical') return 1;
  if (type === 'truss_tri_span') return 4;
  if (type === 'truss_ladder_bar') return 4;
  if (type === 'truss_heavy_spine') return 4;
  return 4;
}

export function getDefaultSectionSizeForTruss(type: BlockType): number {
  if (type === 'truss_heavy_spine') return 0.34;
  if (type === 'truss_tri_span') return 0.22;
  if (type === 'truss_ladder_bar') return 0.22;
  return 0.24;
}

export function normalizeRiggingShape(
  raw?: RiggingShapeParams | null,
  fallbackType: BlockType = 'truss_horizontal',
  fallbackLen?: number
): NormalizedRiggingShape {
  const defLen = getDefaultLengthForTruss(fallbackType, fallbackLen);
  const defProfile = getDefaultProfileForTruss(fallbackType);
  const defSection = getDefaultSectionSizeForTruss(fallbackType);
  const length = clamp(
    raw?.length ?? defLen,
    RIGGING_SHAPE_LIMITS.length.min,
    RIGGING_SHAPE_LIMITS.length.max
  );
  const profile: RiggingProfileId =
    raw?.profile === 'box' ||
    raw?.profile === 'tri' ||
    raw?.profile === 'ladder' ||
    raw?.profile === 'heavy'
      ? raw.profile
      : defProfile;
  const autoBays = clamp(Math.round(length * 2), RIGGING_SHAPE_LIMITS.bays.min, RIGGING_SHAPE_LIMITS.bays.max);
  const bays = raw?.bays !== undefined
    ? Math.round(clamp(raw.bays, RIGGING_SHAPE_LIMITS.bays.min, RIGGING_SHAPE_LIMITS.bays.max))
    : autoBays;

  return {
    length: roundTo(length, 0.25),
    bendDeg: roundTo(clamp(raw?.bendDeg ?? 0, RIGGING_SHAPE_LIMITS.bendDeg.min, RIGGING_SHAPE_LIMITS.bendDeg.max), 1),
    archHeight: roundTo(clamp(raw?.archHeight ?? 0, RIGGING_SHAPE_LIMITS.archHeight.min, RIGGING_SHAPE_LIMITS.archHeight.max), 0.1),
    sCurve: roundTo(clamp(raw?.sCurve ?? 0, RIGGING_SHAPE_LIMITS.sCurve.min, RIGGING_SHAPE_LIMITS.sCurve.max), 0.1),
    twistDeg: roundTo(clamp(raw?.twistDeg ?? 0, RIGGING_SHAPE_LIMITS.twistDeg.min, RIGGING_SHAPE_LIMITS.twistDeg.max), 1),
    sectionSize: roundTo(clamp(raw?.sectionSize ?? defSection, RIGGING_SHAPE_LIMITS.sectionSize.min, RIGGING_SHAPE_LIMITS.sectionSize.max), 0.02),
    taper: roundTo(clamp(raw?.taper ?? 1, RIGGING_SHAPE_LIMITS.taper.min, RIGGING_SHAPE_LIMITS.taper.max), 0.05),
    profile,
    bays,
    scaleX: roundTo(clamp(raw?.scaleX ?? 1, RIGGING_SHAPE_LIMITS.scale.min, RIGGING_SHAPE_LIMITS.scale.max), 0.05),
    scaleY: roundTo(clamp(raw?.scaleY ?? 1, RIGGING_SHAPE_LIMITS.scale.min, RIGGING_SHAPE_LIMITS.scale.max), 0.05),
    scaleZ: roundTo(clamp(raw?.scaleZ ?? 1, RIGGING_SHAPE_LIMITS.scale.min, RIGGING_SHAPE_LIMITS.scale.max), 0.05),
    flipY: Boolean(raw?.flipY),
  };
}

export function hasActiveRiggingShape(
  raw: RiggingShapeParams | undefined | null,
  type: BlockType,
  fallbackLen?: number
): boolean {
  if (!raw) return false;
  const n = normalizeRiggingShape(raw, type, fallbackLen);
  const defLen = getDefaultLengthForTruss(type, fallbackLen);
  const defProfile = getDefaultProfileForTruss(type);
  const defSection = getDefaultSectionSizeForTruss(type);

  if (Math.abs(n.bendDeg) >= 0.5) return true;
  if (Math.abs(n.archHeight) >= 0.05) return true;
  if (Math.abs(n.sCurve) >= 0.05) return true;
  if (Math.abs(n.twistDeg) >= 0.5) return true;
  if (Math.abs(n.taper - 1) >= 0.02) return true;
  if (n.flipY) return true;
  if (Math.abs(n.scaleX - 1) >= 0.02 || Math.abs(n.scaleY - 1) >= 0.02 || Math.abs(n.scaleZ - 1) >= 0.02) {
    return true;
  }
  if (isLinearShapableTruss(type)) {
    if (Math.abs(n.length - defLen) >= 0.05) return true;
    if (Math.abs(n.sectionSize - defSection) >= 0.015) return true;
    if (n.profile !== defProfile) return true;
    const autoBays = clamp(Math.round(n.length * 2), RIGGING_SHAPE_LIMITS.bays.min, RIGGING_SHAPE_LIMITS.bays.max);
    if (raw.bays !== undefined && Math.abs(n.bays - autoBays) >= 1) return true;
  }
  return false;
}

export function compactRiggingShape(
  raw: RiggingShapeParams | undefined | null,
  type: BlockType,
  fallbackLen?: number
): RiggingShapeParams | undefined {
  if (!raw || !hasActiveRiggingShape(raw, type, fallbackLen)) return undefined;
  const n = normalizeRiggingShape(raw, type, fallbackLen);
  const out: RiggingShapeParams = {};
  const defLen = getDefaultLengthForTruss(type, fallbackLen);
  const defProfile = getDefaultProfileForTruss(type);
  const defSection = getDefaultSectionSizeForTruss(type);

  if (isLinearShapableTruss(type) && Math.abs(n.length - defLen) >= 0.05) out.length = n.length;
  if (Math.abs(n.bendDeg) >= 0.5) out.bendDeg = n.bendDeg;
  if (Math.abs(n.archHeight) >= 0.05) out.archHeight = n.archHeight;
  if (Math.abs(n.sCurve) >= 0.05) out.sCurve = n.sCurve;
  if (Math.abs(n.twistDeg) >= 0.5) out.twistDeg = n.twistDeg;
  if (isLinearShapableTruss(type) && Math.abs(n.sectionSize - defSection) >= 0.015) {
    out.sectionSize = n.sectionSize;
  }
  if (Math.abs(n.taper - 1) >= 0.02) out.taper = n.taper;
  if (isLinearShapableTruss(type) && n.profile !== defProfile) out.profile = n.profile;
  if (isLinearShapableTruss(type) && raw.bays !== undefined) out.bays = n.bays;
  if (Math.abs(n.scaleX - 1) >= 0.02) out.scaleX = n.scaleX;
  if (Math.abs(n.scaleY - 1) >= 0.02) out.scaleY = n.scaleY;
  if (Math.abs(n.scaleZ - 1) >= 0.02) out.scaleZ = n.scaleZ;
  if (n.flipY) out.flipY = true;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function mirrorRiggingShape(raw?: RiggingShapeParams | null): RiggingShapeParams | undefined {
  if (!raw) return undefined;
  return {
    ...raw,
    ...(raw.bendDeg !== undefined ? { bendDeg: -raw.bendDeg } : {}),
    ...(raw.sCurve !== undefined ? { sCurve: -raw.sCurve } : {}),
    ...(raw.twistDeg !== undefined ? { twistDeg: -raw.twistDeg } : {}),
  };
}

export function buildRiggingShapeKey(
  raw: RiggingShapeParams | undefined | null,
  type: BlockType,
  fallbackLen?: number
): string {
  if (!hasActiveRiggingShape(raw, type, fallbackLen)) return '';
  const n = normalizeRiggingShape(raw, type, fallbackLen);
  return [
    `p${n.profile}`,
    `l${roundTo(n.length, 0.25).toFixed(2)}`,
    `b${Math.round(n.bendDeg)}`,
    `a${roundTo(n.archHeight, 0.1).toFixed(1)}`,
    `s${roundTo(n.sCurve, 0.1).toFixed(1)}`,
    `tw${Math.round(n.twistDeg)}`,
    `w${roundTo(n.sectionSize, 0.02).toFixed(2)}`,
    `tp${roundTo(n.taper, 0.05).toFixed(2)}`,
    `by${n.bays}`,
    `sx${roundTo(n.scaleX, 0.05).toFixed(2)}`,
    `sy${roundTo(n.scaleY, 0.05).toFixed(2)}`,
    `sz${roundTo(n.scaleZ, 0.05).toFixed(2)}`,
    n.flipY ? 'fy1' : 'fy0',
  ].join('_');
}

function evalCenterlinePosition(
  n: NormalizedRiggingShape,
  t: number,
  centerY: number,
  verticalBase: boolean,
  out: THREE.Vector3
): THREE.Vector3 {
  const L = n.length;
  const u = t - 0.5; // -0.5..+0.5
  const bendRad = (n.bendDeg * Math.PI) / 180;
  const archSign = n.flipY ? -1 : 1;
  const archOffset = archSign * n.archHeight * (1 - 4 * u * u); // 0 at ends, archHeight at mid
  const waveOffset = n.sCurve * Math.sin(u * Math.PI * 2); // 0 at ends & mid, S-wave

  if (verticalBase) {
    // Vertical tower anchored at y = 0, rising to y = L
    let x = 0;
    let y = t * L;
    let z = waveOffset;
    if (Math.abs(bendRad) > 0.015) {
      const r = L / bendRad;
      const phi = t * bendRad;
      // Tangent at base (t=0) points straight up (+Y), curving along +X for bendDeg > 0
      y = r * Math.sin(phi);
      x = r * (1 - Math.cos(phi));
    }
    z += archOffset;
    return out.set(x, y, z);
  }

  // Horizontal span centered around x = 0, sitting around y = centerY
  let x = u * L;
  let z = waveOffset;
  if (Math.abs(bendRad) > 0.015) {
    const r = L / bendRad;
    const phi = u * bendRad;
    // Chord centered symmetrically around x = 0; mid bends toward +Z for positive bendDeg
    x = r * Math.sin(phi);
    z += r * (Math.cos(phi) - Math.cos(bendRad * 0.5));
  }
  const y = centerY + archOffset;
  return out.set(x, y, z);
}

export function sampleRiggingCurve(
  n: NormalizedRiggingShape,
  t: number,
  centerY = 0.5,
  verticalBase = false
): CurveSample {
  const ct = clamp(t, 0, 1);
  const pos = evalCenterlinePosition(n, ct, centerY, verticalBase, new THREE.Vector3());
  const eps = 0.002;
  const pPrev = evalCenterlinePosition(n, Math.max(0, ct - eps), centerY, verticalBase, new THREE.Vector3());
  const pNext = evalCenterlinePosition(n, Math.min(1, ct + eps), centerY, verticalBase, new THREE.Vector3());

  const tangent = pNext.sub(pPrev).normalize();
  if (tangent.lengthSq() < 1e-6) {
    tangent.set(verticalBase ? 0 : 1, verticalBase ? 1 : 0, 0);
  }

  // Parallel-ish reference up axis to avoid sudden flips
  const ref = verticalBase
    ? (Math.abs(tangent.z) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1))
    : (Math.abs(tangent.y) > 0.92 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0));

  const normal = new THREE.Vector3().crossVectors(tangent, ref).normalize();
  const binormal = new THREE.Vector3().crossVectors(normal, tangent).normalize();

  // Apply axial twist around tangent
  const twistRad = ((n.twistDeg * Math.PI) / 180) * (ct - 0.5);
  if (Math.abs(twistRad) > 1e-5) {
    const q = new THREE.Quaternion().setFromAxisAngle(tangent, twistRad);
    normal.applyQuaternion(q).normalize();
    binormal.applyQuaternion(q).normalize();
  }

  const halfWidth = n.sectionSize * (1 + (n.taper - 1) * ct);

  return { pos, tangent, normal, binormal, halfWidth };
}

export function computeRiggingShapeBounds(
  n: NormalizedRiggingShape,
  verticalBase = false,
  centerY = 0.5
): { w: number; h: number; d: number; minY: number; box: THREE.Box3 } {
  const box = new THREE.Box3();
  const steps = Math.max(8, n.bays);
  const pad = Math.max(n.sectionSize, n.sectionSize * n.taper) + 0.08;
  const pt = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    const sample = sampleRiggingCurve(n, i / steps, centerY, verticalBase);
    pt.copy(sample.pos).addScaledVector(sample.normal, pad).addScaledVector(sample.binormal, pad);
    box.expandByPoint(pt);
    pt.copy(sample.pos).addScaledVector(sample.normal, -pad).addScaledVector(sample.binormal, pad);
    box.expandByPoint(pt);
    pt.copy(sample.pos).addScaledVector(sample.normal, pad).addScaledVector(sample.binormal, -pad);
    box.expandByPoint(pt);
    pt.copy(sample.pos).addScaledVector(sample.normal, -pad).addScaledVector(sample.binormal, -pad);
    box.expandByPoint(pt);
  }
  const size = new THREE.Vector3();
  box.getSize(size);
  return {
    w: Math.max(0.5, size.x),
    h: Math.max(0.5, size.y),
    d: Math.max(0.5, size.z),
    minY: box.min.y,
    box,
  };
}

export function getRiggingEndPorts(
  data: VoxelBlock
): Array<{ pos: [number, number, number]; normal: [number, number, number]; kind: 'end' | 'side' }> {
  const verticalBase = data.type === 'truss_vertical';
  const n = normalizeRiggingShape(data.rigShape, data.type, data.trussLen);
  const start = sampleRiggingCurve(n, 0, verticalBase ? 0 : 0.5, verticalBase);
  const mid = sampleRiggingCurve(n, 0.5, verticalBase ? 0 : 0.5, verticalBase);
  const end = sampleRiggingCurve(n, 1, verticalBase ? 0 : 0.5, verticalBase);

  return [
    {
      pos: [start.pos.x, start.pos.y, start.pos.z],
      normal: [-start.tangent.x, -start.tangent.y, -start.tangent.z],
      kind: 'end',
    },
    {
      pos: [end.pos.x, end.pos.y, end.pos.z],
      normal: [end.tangent.x, end.tangent.y, end.tangent.z],
      kind: 'end',
    },
    {
      pos: [
        mid.pos.x + mid.binormal.x * (mid.halfWidth + 0.032),
        mid.pos.y + mid.binormal.y * (mid.halfWidth + 0.032),
        mid.pos.z + mid.binormal.z * (mid.halfWidth + 0.032),
      ],
      normal: [mid.binormal.x, mid.binormal.y, mid.binormal.z],
      kind: 'side',
    },
    {
      pos: [
        mid.pos.x - mid.binormal.x * (mid.halfWidth + 0.032),
        mid.pos.y - mid.binormal.y * (mid.halfWidth + 0.032),
        mid.pos.z - mid.binormal.z * (mid.halfWidth + 0.032),
      ],
      normal: [-mid.binormal.x, -mid.binormal.y, -mid.binormal.z],
      kind: 'side',
    },
  ];
}

function getProfileOffsets(profile: RiggingProfileId): Array<[number, number]> {
  switch (profile) {
    case 'tri':
      return [
        [0, 1.0],
        [-0.95, -0.78],
        [0.95, -0.78],
      ];
    case 'ladder':
      return [
        [0, -1],
        [0, 1],
      ];
    case 'heavy':
    case 'box':
    default:
      return [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ];
  }
}

const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);

function prepGeo(geo: THREE.BufferGeometry, matrix?: THREE.Matrix4): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (matrix) g.applyMatrix4(matrix);
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
      g.deleteAttribute(attr);
    }
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv && g.attributes.position) {
    const pos = g.attributes.position;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = pos.getX(i) * 0.5 + 0.5;
      uvs[i * 2 + 1] = pos.getY(i) * 0.5 + 0.5;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  geo.dispose();
  return g;
}

function addStrut(
  list: THREE.BufferGeometry[],
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  segs = 6
) {
  _dir.copy(b).sub(a);
  const len = _dir.length();
  if (len < 0.006) return;
  _dir.divideScalar(len);
  _mid.copy(a).add(b).multiplyScalar(0.5);
  _quat.setFromUnitVectors(_up, _dir);
  _mat4.compose(_mid, _quat, _one);
  list.push(prepGeo(new THREE.CylinderGeometry(radius, radius, len, segs), _mat4));
}

function addOrientedCyl(
  list: THREE.BufferGeometry[],
  center: THREE.Vector3,
  axis: THREE.Vector3,
  rTop: number,
  rBot: number,
  len: number,
  segs = 8
) {
  _dir.copy(axis).normalize();
  _quat.setFromUnitVectors(_up, _dir);
  _mat4.compose(center, _quat, _one);
  list.push(prepGeo(new THREE.CylinderGeometry(rTop, rBot, len, segs), _mat4));
}

function addBasePlate(
  steelGeos: THREE.BufferGeometry[],
  brassGeos: THREE.BufferGeometry[],
  center: THREE.Vector3,
  halfW: number
) {
  const plateW = Math.max(0.72, halfW * 3.1);
  const plateMat = new THREE.Matrix4().makeTranslation(center.x, center.y + 0.028, center.z);
  steelGeos.push(prepGeo(new THREE.BoxGeometry(plateW, 0.055, plateW), plateMat));
  const outDist = plateW * 0.56;
  for (const [ox, oz] of [
    [-outDist, -outDist],
    [outDist, -outDist],
    [-outDist, outDist],
    [outDist, outDist],
  ]) {
    const footMat = new THREE.Matrix4().makeTranslation(center.x + ox, center.y + 0.02, center.z + oz);
    steelGeos.push(prepGeo(new THREE.CylinderGeometry(0.075, 0.085, 0.04, 8), footMat));
    const pinMat = new THREE.Matrix4().makeTranslation(center.x + ox, center.y + 0.055, center.z + oz);
    brassGeos.push(prepGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 6), pinMat));
    addStrut(
      steelGeos,
      new THREE.Vector3(center.x + ox * 0.42, center.y + 0.34, center.z + oz * 0.42),
      new THREE.Vector3(center.x + ox, center.y + 0.04, center.z + oz),
      0.022,
      6
    );
  }
}

export function buildShapedRiggingGeometries(
  n: NormalizedRiggingShape,
  options: { verticalBase?: boolean; includeTowerBaseplate?: boolean; centerY?: number } = {}
): {
  aluGeos: THREE.BufferGeometry[];
  steelGeos: THREE.BufferGeometry[];
  brassGeos: THREE.BufferGeometry[];
  bounds: ReturnType<typeof computeRiggingShapeBounds>;
} {
  const verticalBase = Boolean(options.verticalBase);
  const centerY = options.centerY ?? (verticalBase ? 0 : 0.5);
  const aluGeos: THREE.BufferGeometry[] = [];
  const steelGeos: THREE.BufferGeometry[] = [];
  const brassGeos: THREE.BufferGeometry[] = [];

  const offsets = getProfileOffsets(n.profile);
  const chordCount = offsets.length;
  const isHeavy = n.profile === 'heavy';
  const chordRadius = isHeavy ? 0.04 : Math.max(0.022, Math.min(0.036, n.sectionSize * 0.135));
  const braceRadius = isHeavy ? 0.018 : Math.max(0.011, chordRadius * 0.46);

  // Smooth tessellation: add extra smoothness when curved/twisted
  const curvatureAmount = Math.abs(n.bendDeg) / 45 + Math.abs(n.archHeight) + Math.abs(n.sCurve) + Math.abs(n.twistDeg) / 90;
  const bays = Math.max(
    2,
    Math.min(36, Math.max(n.bays, Math.round(curvatureAmount * 3 + n.length * 1.25)))
  );

  const rings: THREE.Vector3[][] = [];
  const samples: CurveSample[] = [];
  for (let i = 0; i <= bays; i++) {
    const s = sampleRiggingCurve(n, i / bays, centerY, verticalBase);
    samples.push(s);
    const ring = offsets.map(([su, sv]) =>
      s.pos
        .clone()
        .addScaledVector(s.normal, su * s.halfWidth)
        .addScaledVector(s.binormal, sv * s.halfWidth)
    );
    rings.push(ring);
  }

  // Optional tower baseplate when vertical truss sits on the floor
  if (verticalBase && options.includeTowerBaseplate) {
    addBasePlate(steelGeos, brassGeos, samples[0].pos, samples[0].halfWidth);
  }

  // Chords, cross-frames, and diagonal web bracing
  for (let b = 0; b <= bays; b++) {
    const r0 = rings[b];
    const isEndFrame = b === 0 || b === bays;
    const isBulkhead = isHeavy && b % 2 === 0;

    // Cross-frame rungs
    if (isEndFrame || isBulkhead || n.profile === 'ladder' || n.profile === 'tri' || b % 2 === 0) {
      if (chordCount === 2) {
        addStrut(aluGeos, r0[0], r0[1], isEndFrame ? braceRadius * 1.35 : braceRadius * 1.05, 5);
      } else {
        for (let f = 0; f < chordCount; f++) {
          const nf = (f + 1) % chordCount;
          addStrut(
            isBulkhead && !isEndFrame ? steelGeos : aluGeos,
            r0[f],
            r0[nf],
            isEndFrame ? braceRadius * 1.3 : braceRadius * 1.05,
            5
          );
        }
      }
    }

    if (b < bays) {
      const r1 = rings[b + 1];
      for (let f = 0; f < chordCount; f++) {
        // Primary longitudinal chord
        addStrut(aluGeos, r0[f], r1[f], chordRadius, 7);

        // Diagonal bracing
        const nf = (f + 1) % chordCount;
        if (chordCount === 2 && f === 1) continue; // ladder only has 1 face
        const flip = (b + f) % 2 === 0;
        addStrut(aluGeos, flip ? r0[f] : r1[f], flip ? r1[nf] : r0[nf], braceRadius, 5);
        if (isHeavy || chordCount >= 3) {
          addStrut(aluGeos, flip ? r1[f] : r0[f], flip ? r0[nf] : r1[nf], braceRadius * 0.88, 4);
        }
      }
    }
  }

  // Conical steel spigots & brass R-clip locking pins on both curved ends
  for (const endIdx of [0, bays]) {
    const sample = samples[endIdx];
    const dirSign = endIdx === 0 ? -1 : 1;
    const spigotAxis = sample.tangent.clone().multiplyScalar(dirSign);
    for (let c = 0; c < chordCount; c++) {
      const corner = rings[endIdx][c];
      const spPos = corner.clone().addScaledVector(spigotAxis, 0.025);
      addOrientedCyl(steelGeos, spPos, spigotAxis, chordRadius * 0.72, chordRadius * 1.05, 0.068, 7);
      const pinPos = corner.clone().addScaledVector(spigotAxis, -0.015);
      addOrientedCyl(brassGeos, pinPos, sample.binormal, 0.0085, 0.0085, chordRadius * 2.4, 5);
    }
  }

  // Steel end gusset collar band at both ends for box/heavy trusses
  if (chordCount === 4) {
    for (const endIdx of [0, bays]) {
      const s = samples[endIdx];
      const r = rings[endIdx];
      const inset = s.tangent.clone().multiplyScalar(endIdx === 0 ? 0.018 : -0.018);
      for (let f = 0; f < 4; f++) {
        const a = r[f].clone().add(inset);
        const b = r[(f + 1) % 4].clone().add(inset);
        addStrut(steelGeos, a, b, braceRadius * 1.45, 6);
      }
    }
  }

  const bounds = computeRiggingShapeBounds(n, verticalBase, centerY);
  return { aluGeos, steelGeos, brassGeos, bounds };
}

/**
 * Deform a prebuilt complex truss template (arch, ring, hex pod, curved wing, roof, etc.)
 * using scale multipliers, bend angle, parabolic arch rise, S-wave, axial twist, and taper.
 */
export function deformBufferGeometryByRigShape(
  src: THREE.BufferGeometry,
  n: NormalizedRiggingShape,
  localSpanX: number,
  localMinY: number,
  localMaxY: number
): THREE.BufferGeometry {
  const geo = src.clone();
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const halfSpan = Math.max(0.5, localSpanX * 0.5);
  const height = Math.max(0.25, localMaxY - localMinY);
  const bendRad = (n.bendDeg * Math.PI) / 180;
  const twistRadTotal = (n.twistDeg * Math.PI) / 180;
  const archSign = n.flipY ? -1 : 1;

  for (let i = 0; i < posAttr.count; i++) {
    let x = posAttr.getX(i) * n.scaleX;
    let y = (posAttr.getY(i) - localMinY) * n.scaleY + localMinY;
    let z = posAttr.getZ(i) * n.scaleZ;

    const sxHalf = halfSpan * n.scaleX;
    const t = clamp((x + sxHalf) / (2 * sxHalf), 0, 1);
    const u = t - 0.5;

    // Taper Y & Z along X
    const taperFactor = 1 + (n.taper - 1) * t;
    const yRel = y - localMinY;
    y = localMinY + yRel * taperFactor;
    z *= taperFactor;

    // Twist around X axis along the span
    if (Math.abs(twistRadTotal) > 1e-4) {
      const ang = twistRadTotal * u;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const cy = y - (localMinY + height * n.scaleY * 0.5);
      const ny = cy * ca - z * sa;
      const nz = cy * sa + z * ca;
      y = localMinY + height * n.scaleY * 0.5 + ny;
      z = nz;
    }

    // Parabolic vertical arch
    if (Math.abs(n.archHeight) > 0.01) {
      y += archSign * n.archHeight * (1 - 4 * u * u);
    }

    // S-curve wave
    if (Math.abs(n.sCurve) > 0.01) {
      z += n.sCurve * Math.sin(u * Math.PI * 2);
    }

    // Circular bend in XZ
    if (Math.abs(bendRad) > 0.015) {
      const L = Math.max(0.5, 2 * sxHalf);
      const r = L / bendRad;
      const phi = u * bendRad;
      const radial = r + z;
      x = radial * Math.sin(phi);
      z = radial * Math.cos(phi) - r * Math.cos(bendRad * 0.5);
    }

    posAttr.setXYZ(i, x, y, z);
  }

  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export function mergeRigGeoList(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (list.length === 0) return null;
  if (list.length === 1) return list[0];
  const merged = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  return merged;
}
