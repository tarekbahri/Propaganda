import * as THREE from 'three';
import type { BlockType, VoxelBlock } from '../types/stage';
import {
  hasActiveRiggingShape,
  isLinearShapableTruss,
  normalizeRiggingShape,
  sampleRiggingCurve,
  type CurveSample,
} from './riggingShaper';

export interface CurvedAttachResult {
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  t: number;
  face: 'top' | 'bottom' | 'front' | 'back';
  surfacePoint: [number, number, number];
  surfaceNormal: [number, number, number];
}

export interface ClosestCurveHit {
  t: number;
  sample: CurveSample;
  distSq: number;
}

const _up = new THREE.Vector3(0, 1, 0);
const _xAxis = new THREE.Vector3(1, 0, 0);
const _localPt = new THREE.Vector3();
const _delta = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _qBlock = new THREE.Quaternion();
const _qBlockInv = new THREE.Quaternion();
const _qAlign = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();
const _rotMat = new THREE.Matrix4();
const _invRotMat = new THREE.Matrix4();
const _localNorm = new THREE.Vector3();
const _faceLocalNorm = new THREE.Vector3();
const _faceWorldNorm = new THREE.Vector3();
const _tanWorld = new THREE.Vector3();
const _sideWorld = new THREE.Vector3();
const _surfPtLocal = new THREE.Vector3();
const _surfPtWorld = new THREE.Vector3();
const _basisMat = new THREE.Matrix4();

/**
 * Find closest parameter t in [0, 1] along a parametric linear rigging truss curve
 * using a coarse sweep followed by local golden-style refinement.
 */
export function findClosestPointOnRiggingCurve(
  block: VoxelBlock,
  localPoint: THREE.Vector3,
  coarseSteps = 44
): ClosestCurveHit {
  const verticalBase = block.type === 'truss_vertical';
  const centerY = verticalBase ? 0 : 0.5;
  const norm = normalizeRiggingShape(block.rigShape, block.type, block.trussLen);

  let bestT = 0.5;
  let bestDistSq = Infinity;
  let bestSample = sampleRiggingCurve(norm, 0.5, centerY, verticalBase);

  for (let i = 0; i <= coarseSteps; i++) {
    const t = i / coarseSteps;
    const s = sampleRiggingCurve(norm, t, centerY, verticalBase);
    const dSq = s.pos.distanceToSquared(localPoint);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestT = t;
      bestSample = s;
    }
  }

  // Refine locally around bestT
  let span = 1 / coarseSteps;
  for (let iter = 0; iter < 5; iter++) {
    span *= 0.5;
    for (const dir of [-1, 1]) {
      const candT = Math.max(0, Math.min(1, bestT + dir * span));
      const s = sampleRiggingCurve(norm, candT, centerY, verticalBase);
      const dSq = s.pos.distanceToSquared(localPoint);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestT = candT;
        bestSample = s;
      }
    }
  }

  return { t: bestT, sample: bestSample, distSq: bestDistSq };
}

/**
 * Build an orthonormal world quaternion where local +Y points along `worldNormal`
 * and local +X tracks `tangentHint` when provided (keeping bars/movers/scenic aligned along truss curves).
 */
export function buildSurfaceAlignedQuaternion(
  worldNormal: THREE.Vector3,
  tangentHint?: THREE.Vector3 | null,
  userRotY = 0
): THREE.Quaternion {
  const yAxis = worldNormal.clone().normalize();
  if (yAxis.lengthSq() < 1e-6) yAxis.set(0, 1, 0);

  const qOut = new THREE.Quaternion();

  if (tangentHint && tangentHint.lengthSq() > 1e-4) {
    // Project tangent onto plane perpendicular to surface normal
    const xAxis = tangentHint
      .clone()
      .addScaledVector(yAxis, -tangentHint.dot(yAxis));
    if (xAxis.lengthSq() > 1e-4) {
      xAxis.normalize();
      const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();
      // Re-orthogonalize xAxis just to be numerically exact
      xAxis.crossVectors(yAxis, zAxis).normalize();
      _basisMat.makeBasis(xAxis, yAxis, zAxis);
      qOut.setFromRotationMatrix(_basisMat);
      if (Math.abs(userRotY) > 1e-5) {
        _qYaw.setFromAxisAngle(yAxis, userRotY);
        qOut.premultiply(_qYaw);
      }
      return qOut.normalize();
    }
  }

  qOut.setFromUnitVectors(_up, yAxis);
  if (Math.abs(userRotY) > 1e-5) {
    _qYaw.setFromAxisAngle(yAxis, userRotY);
    qOut.premultiply(_qYaw);
  }
  return qOut.normalize();
}

/**
 * Align ANY placed fixture, laser, pixel bar, audio cabinet, or scenic/decoration item
 * flush onto a world-space surface normal (angled roof, ramp, tilted truss, arch, wing, wall).
 */
export function computeWorldSurfaceAlignRotation(
  worldNormal: THREE.Vector3,
  userRotY = 0,
  tangentHint?: THREE.Vector3 | null
): [number, number, number] {
  const q = buildSurfaceAlignedQuaternion(worldNormal, tangentHint, userRotY);
  _euler.setFromQuaternion(q, 'YXZ');
  return [_euler.x, _euler.y, _euler.z];
}

/**
 * Check whether a block is a parametric curved/shaped linear truss whose surface
 * attachment frame should be evaluated directly along its real 3D spline curve.
 */
export function isCurvedLinearTrussBlock(block: VoxelBlock): boolean {
  return (
    isLinearShapableTruss(block.type) &&
    hasActiveRiggingShape(block.rigShape, block.type, block.trussLen)
  );
}

/**
 * Compute exact flush attachment position & orientation for placing ANY lighting,
 * FX, audio, LED, or scenic/decoration piece onto a curved/shaped/twisted truss.
 * Zero clipping and zero floating gap — follows the curve angle and axial twist seamlessly.
 */
export function computeCurvedTrussAttachTransform(params: {
  hitBlock: VoxelBlock;
  worldHitPoint: THREE.Vector3;
  worldHitNormal?: THREE.Vector3 | null;
  previewLocalBox: THREE.Box3;
  userRotX?: number;
  userRotY?: number;
  userRotZ?: number;
  /** Snap t along curve in increments (0 = smooth continuous placement) */
  snapStepT?: number;
  /** Chord surface clearance (default 0.032 = chord radius) */
  chordRadius?: number;
}): CurvedAttachResult | null {
  const {
    hitBlock,
    worldHitPoint,
    previewLocalBox,
    userRotX = 0,
    userRotY = 0,
    userRotZ = 0,
    snapStepT = 0,
    chordRadius = 0.034,
  } = params;

  if (!isCurvedLinearTrussBlock(hitBlock)) return null;

  _euler.set(hitBlock.rotX ?? 0, hitBlock.rotY, hitBlock.rotZ ?? 0, 'YXZ');
  _qBlock.setFromEuler(_euler);
  _qBlockInv.copy(_qBlock).invert();

  // Transform world hit point into truss local space
  _localPt
    .set(
      worldHitPoint.x - hitBlock.gx,
      worldHitPoint.y - hitBlock.gy,
      worldHitPoint.z - hitBlock.gz
    )
    .applyQuaternion(_qBlockInv);

  const closest = findClosestPointOnRiggingCurve(hitBlock, _localPt);
  let t = closest.t;
  let sample = closest.sample;
  if (snapStepT > 0) {
    const verticalBase = hitBlock.type === 'truss_vertical';
    const norm = normalizeRiggingShape(hitBlock.rigShape, hitBlock.type, hitBlock.trussLen);
    t = Math.max(0, Math.min(1, Math.round(t / snapStepT) * snapStepT));
    sample = sampleRiggingCurve(norm, t, verticalBase ? 0 : 0.5, verticalBase);
  }

  // Decide which outer face of the truss cross-section the cursor is closest to
  _delta.copy(_localPt).sub(sample.pos);
  const projBinormal = _delta.dot(sample.binormal);
  const projNormal = _delta.dot(sample.normal);

  let face: CurvedAttachResult['face'] = 'top';
  if (Math.abs(projBinormal) >= Math.abs(projNormal)) {
    if (projBinormal >= 0) {
      face = 'top';
      _faceLocalNorm.copy(sample.binormal);
    } else {
      face = 'bottom';
      _faceLocalNorm.copy(sample.binormal).negate();
    }
  } else {
    if (projNormal >= 0) {
      face = 'front';
      _faceLocalNorm.copy(sample.normal);
    } else {
      face = 'back';
      _faceLocalNorm.copy(sample.normal).negate();
    }
  }

  const outerOffset = sample.halfWidth + chordRadius;
  _surfPtLocal.copy(sample.pos).addScaledVector(_faceLocalNorm, outerOffset);

  // Transform surface point, outward normal, and curve tangent to world space
  _surfPtWorld
    .copy(_surfPtLocal)
    .applyQuaternion(_qBlock)
    .add(new THREE.Vector3(hitBlock.gx, hitBlock.gy, hitBlock.gz));

  _faceWorldNorm.copy(_faceLocalNorm).applyQuaternion(_qBlock).normalize();
  _tanWorld.copy(sample.tangent).applyQuaternion(_qBlock).normalize();

  // Compute orientation matching outward surface normal + truss tangent
  _qAlign.copy(buildSurfaceAlignedQuaternion(_faceWorldNorm, _tanWorld, userRotY));

  // If user added deliberate extra local tilt (X/Z), apply it after surface alignment
  if (Math.abs(userRotX) > 0.01 || Math.abs(userRotZ) > 0.01) {
    _euler.set(userRotX, 0, userRotZ, 'YXZ');
    _qYaw.setFromEuler(_euler);
    _qAlign.multiply(_qYaw).normalize();
  }

  _euler.setFromQuaternion(_qAlign, 'YXZ');
  const rotX = _euler.x;
  const rotY = _euler.y;
  const rotZ = _euler.z;

  // Support-projection along attachment normal so fixture base sits 100% flush with zero clipping
  _rotMat.makeRotationFromQuaternion(_qAlign);
  _invRotMat.copy(_rotMat).transpose();
  _localNorm.copy(_faceWorldNorm).applyMatrix4(_invRotMat).normalize();

  const minProj =
    (_localNorm.x >= 0 ? previewLocalBox.min.x : previewLocalBox.max.x) * _localNorm.x +
    (_localNorm.y >= 0 ? previewLocalBox.min.y : previewLocalBox.max.y) * _localNorm.y +
    (_localNorm.z >= 0 ? previewLocalBox.min.z : previewLocalBox.max.z) * _localNorm.z;

  const x = Number((_surfPtWorld.x - _faceWorldNorm.x * minProj).toFixed(4));
  const y = Number((_surfPtWorld.y - _faceWorldNorm.y * minProj).toFixed(4));
  const z = Number((_surfPtWorld.z - _faceWorldNorm.z * minProj).toFixed(4));

  // Unused helper reference guard
  void _xAxis;
  void _sideWorld;

  return {
    x,
    y,
    z,
    rotX: Number(rotX.toFixed(5)),
    rotY: Number(rotY.toFixed(5)),
    rotZ: Number(rotZ.toFixed(5)),
    t,
    face,
    surfacePoint: [
      Number(_surfPtWorld.x.toFixed(4)),
      Number(_surfPtWorld.y.toFixed(4)),
      Number(_surfPtWorld.z.toFixed(4)),
    ],
    surfaceNormal: [
      Number(_faceWorldNorm.x.toFixed(4)),
      Number(_faceWorldNorm.y.toFixed(4)),
      Number(_faceWorldNorm.z.toFixed(4)),
    ],
  };
}

/**
 * Determine whether a block type should auto-align flush to any surface normal/angle
 * (lights, lasers, pixel bars, audio, FX, LED panels, and scenic/decoration pieces).
 */
export function shouldAutoAlignToSurface(type: BlockType): boolean {
  // Ground-locked venue elements / stage decks stay level on flat floors;
  // everything else (lighting, FX, lasers, audio, LED, scenic/decor) tilts flush to angled surfaces!
  if (
    type === 'stage_block' ||
    type === 'crowd_small' ||
    type === 'crowd_large' ||
    type === 'crowd_row' ||
    type === 'mojo_barrier'
  ) {
    return false;
  }
  return true;
}
