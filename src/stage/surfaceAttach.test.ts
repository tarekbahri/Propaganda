import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  computeCurvedTrussAttachTransform,
  computeWorldSurfaceAlignRotation,
  findClosestPointOnRiggingCurve,
  isCurvedLinearTrussBlock,
  shouldAutoAlignToSurface,
} from './surfaceAttach';
import { getRiggingEndPorts, normalizeRiggingShape, sampleRiggingCurve } from './riggingShaper';
import { solveMagneticSnap } from './magneticSnap';
import type { BlockType, LedWallConfig, StageBlockConfig, VoxelBlock } from '../types/stage';

const DEFAULT_STAGE_CFG: StageBlockConfig = {
  shape: 'cube',
  scaleW: 1,
  scaleH: 1,
};

const DEFAULT_LED_CFG: LedWallConfig = {
  width: 4,
  height: 2,
  useMedia: false,
};

test('shouldAutoAlignToSurface aligns lighting, FX, audio, LED, and scenic decorations while keeping floor blocks level', () => {
  const autoAligned: BlockType[] = [
    'beam_mover',
    'blinder',
    'beambar_10r',
    'laser_tri_prism_pod',
    'line_array',
    'subwoofer',
    'flame_jet',
    'scenic_lotus_bloom',
    'skull_monument',
    'led_wall',
    'truss_horizontal',
  ];
  for (const t of autoAligned) {
    assert.equal(shouldAutoAlignToSurface(t), true, `${t} should auto-align to surface angle`);
  }
  assert.equal(shouldAutoAlignToSurface('stage_block'), false);
  assert.equal(shouldAutoAlignToSurface('crowd_small'), false);
  assert.equal(shouldAutoAlignToSurface('crowd_large'), false);
  assert.equal(shouldAutoAlignToSurface('crowd_row'), false);
  assert.equal(shouldAutoAlignToSurface('mojo_barrier'), false);
});

test('findClosestPointOnRiggingCurve locates endpoints and apex accurately on arched and S-wave trusses', () => {
  const arch: VoxelBlock = {
    id: 'arch-1',
    type: 'truss_horizontal',
    gx: 0,
    gy: 5,
    gz: 0,
    rotY: 0,
    trussLen: 4,
    rigShape: { length: 8, archHeight: 3 },
  };
  const norm = normalizeRiggingShape(arch.rigShape, arch.type, arch.trussLen);
  const apex = sampleRiggingCurve(norm, 0.5, 0.5, false);
  const hitApex = findClosestPointOnRiggingCurve(arch, apex.pos.clone().add(new THREE.Vector3(0, 0.3, 0)));
  assert.ok(Math.abs(hitApex.t - 0.5) < 0.03, `Expected t near 0.5, got ${hitApex.t}`);

  const endSample = sampleRiggingCurve(norm, 1, 0.5, false);
  const hitEnd = findClosestPointOnRiggingCurve(arch, endSample.pos.clone());
  assert.ok(hitEnd.t > 0.96, `Expected t near 1.0, got ${hitEnd.t}`);

  const swave: VoxelBlock = {
    id: 'wave-1',
    type: 'truss_horizontal',
    gx: 0,
    gy: 4,
    gz: 0,
    rotY: 0,
    rigShape: { length: 10, sCurve: 2 },
  };
  assert.equal(isCurvedLinearTrussBlock(swave), true);
  const normWave = normalizeRiggingShape(swave.rigShape, swave.type, swave.trussLen);
  const quarter = sampleRiggingCurve(normWave, 0.25, 0.5, false);
  const hitQuarter = findClosestPointOnRiggingCurve(swave, quarter.pos.clone());
  assert.ok(Math.abs(hitQuarter.t - 0.25) < 0.04, `Expected t near 0.25, got ${hitQuarter.t}`);
});

test('computeCurvedTrussAttachTransform clamps flush onto sloped arch chord with zero clipping and correct normal tilt', () => {
  const arch: VoxelBlock = {
    id: 'arch-2',
    type: 'truss_horizontal',
    gx: 0,
    gy: 6,
    gz: 0,
    rotY: 0,
    rigShape: { length: 8, archHeight: 3 },
  };
  const norm = normalizeRiggingShape(arch.rigShape, arch.type, arch.trussLen);
  // Sample the sloped left quarter of the arch (t = 0.2)
  const s = sampleRiggingCurve(norm, 0.2, 0.5, false);
  const worldHitTop = new THREE.Vector3(
    arch.gx + s.pos.x + s.binormal.x * 0.4,
    arch.gy + s.pos.y + s.binormal.y * 0.4,
    arch.gz + s.pos.z + s.binormal.z * 0.4
  );

  // Fixture local box: 0.4m wide, 0.6m tall, base at y=0
  const fixtureBox = new THREE.Box3(
    new THREE.Vector3(-0.2, 0, -0.2),
    new THREE.Vector3(0.2, 0.6, 0.2)
  );

  const topAttach = computeCurvedTrussAttachTransform({
    hitBlock: arch,
    worldHitPoint: worldHitTop,
    previewLocalBox: fixtureBox,
  });
  assert.ok(topAttach, 'Expected valid attach result');
  assert.equal(topAttach.face, 'top');
  // Since the left side of the arch slopes upward (+X, +Y), the outward normal must tilt left (-X, +Y)
  assert.ok(topAttach.surfaceNormal[0] < -0.2, `Expected tilted outward normal X < -0.2, got ${topAttach.surfaceNormal[0]}`);
  assert.ok(topAttach.surfaceNormal[1] > 0.4, `Expected upward outward normal Y > 0.4, got ${topAttach.surfaceNormal[1]}`);
  // Fixture origin (base y=0) sits flush right on surfacePoint with zero clipping/gap
  const distToSurface = Math.hypot(
    topAttach.x - topAttach.surfacePoint[0],
    topAttach.y - topAttach.surfacePoint[1],
    topAttach.z - topAttach.surfacePoint[2]
  );
  assert.ok(distToSurface < 0.01, `Expected flush mount (dist < 0.01), got ${distToSurface}`);

  // Underside attach should flip outward normal downward
  const worldHitBot = new THREE.Vector3(
    arch.gx + s.pos.x - s.binormal.x * 0.4,
    arch.gy + s.pos.y - s.binormal.y * 0.4,
    arch.gz + s.pos.z - s.binormal.z * 0.4
  );
  const botAttach = computeCurvedTrussAttachTransform({
    hitBlock: arch,
    worldHitPoint: worldHitBot,
    previewLocalBox: fixtureBox,
  });
  assert.ok(botAttach);
  assert.equal(botAttach.face, 'bottom');
  assert.ok(botAttach.surfaceNormal[1] < -0.3, `Expected downward normal Y < -0.3, got ${botAttach.surfaceNormal[1]}`);
});

test('computeWorldSurfaceAlignRotation tilts local +Y flush onto 45° inclined normal', () => {
  const n = new THREE.Vector3(1, 1, 0).normalize();
  const [rx, ry, rz] = computeWorldSurfaceAlignRotation(n, 0);
  const euler = new THREE.Euler(rx, ry, rz, 'YXZ');
  const localUp = new THREE.Vector3(0, 1, 0).applyEuler(euler).normalize();
  assert.ok(localUp.dot(n) > 0.999, `Expected aligned +Y dot > 0.999, got ${localUp.dot(n)}`);
});

test('solveMagneticSnap mates straight truss end-to-end onto real curved truss endpoint tangent', () => {
  const curved: VoxelBlock = {
    id: 'curved-host',
    type: 'truss_horizontal',
    gx: 0,
    gy: 6,
    gz: 0,
    rotY: 0,
    rigShape: { length: 8, bendDeg: 90 },
  };
  const ports = getRiggingEndPorts(curved);
  const endPort = ports[1];
  assert.ok(endPort.kind === 'end');

  // Place cursor right outside the curved truss's real right endpoint
  const cursorPt: [number, number, number] = [
    curved.gx + endPort.pos[0] + endPort.normal[0] * 0.4,
    curved.gy + endPort.pos[1] + endPort.normal[1] * 0.4,
    curved.gz + endPort.pos[2] + endPort.normal[2] * 0.4,
  ];

  const snap = solveMagneticSnap({
    selectedType: 'truss_horizontal',
    stageConfig: DEFAULT_STAGE_CFG,
    ledConfig: DEFAULT_LED_CFG,
    trussSpanLength: 2,
    rotY: 0,
    cursorPt,
    hitBlockId: curved.id,
    hitNormal: endPort.normal,
    existingBlocks: [curved],
    previewLocalMinY: 0.228,
    gridHalfExtent: 30,
  });

  assert.ok(snap, 'Expected magnetic snap onto real curved endpoint');
  assert.equal(snap.snapKind, 'truss');

  // The snapped truss's left end (-1, 0.5, 0) rotated into world space must sit right on the curved end port!
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(snap.rotX, snap.rotY, snap.rotZ, 'YXZ'));
  const leftEndWorld = new THREE.Vector3(-1, 0.5, 0).applyQuaternion(q).add(new THREE.Vector3(snap.x, snap.y, snap.z));
  const rightEndWorld = new THREE.Vector3(1, 0.5, 0).applyQuaternion(q).add(new THREE.Vector3(snap.x, snap.y, snap.z));
  const target = new THREE.Vector3(curved.gx + endPort.pos[0], curved.gy + endPort.pos[1], curved.gz + endPort.pos[2]);
  const minDist = Math.min(leftEndWorld.distanceTo(target), rightEndWorld.distanceTo(target));
  assert.ok(minDist < 0.05, `Expected snapped truss end flush to curved endpoint (< 0.05m), got ${minDist}`);
});
