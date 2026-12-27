import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRiggingShapeKey,
  buildShapedRiggingGeometries,
  compactRiggingShape,
  hasActiveRiggingShape,
  mirrorRiggingShape,
  normalizeRiggingShape,
  sampleRiggingCurve,
} from './riggingShaper';
import { getBatchKeyForBlock, getOrBuildBatchedTemplate } from './mergedTemplates';
import { getBlockDimensions } from './fixtureBuilders';
import type { RiggingProfileId, VoxelBlock } from '../types/stage';

test('normalizeRiggingShape clamps extreme values and handles defaults', () => {
  const n = normalizeRiggingShape(
    {
      length: 999,
      bendDeg: -400,
      archHeight: 50,
      sCurve: -20,
      twistDeg: 900,
      sectionSize: 0.01,
      taper: 5,
      bays: 99,
    },
    'truss_horizontal',
    4
  );
  assert.equal(n.length, 24);
  assert.equal(n.bendDeg, -180);
  assert.equal(n.archHeight, 8);
  assert.equal(n.sCurve, -5);
  assert.equal(n.twistDeg, 360);
  assert.equal(n.sectionSize, 0.12);
  assert.equal(n.taper, 1.8);
  assert.equal(n.bays, 32);
  assert.equal(n.profile, 'box');
});

test('hasActiveRiggingShape, compactRiggingShape, and mirrorRiggingShape work cleanly', () => {
  assert.equal(hasActiveRiggingShape(undefined, 'truss_horizontal', 4), false);
  assert.equal(hasActiveRiggingShape({ length: 4, bendDeg: 0, archHeight: 0 }, 'truss_horizontal', 4), false);
  assert.equal(hasActiveRiggingShape({ length: 8 }, 'truss_horizontal', 4), true);
  assert.equal(hasActiveRiggingShape({ bendDeg: 45 }, 'truss_circle_ring'), true);

  const compacted = compactRiggingShape(
    { length: 8, bendDeg: 60, archHeight: 0, sCurve: 0, twistDeg: 0, profile: 'box' },
    'truss_horizontal',
    4
  );
  assert.deepEqual(compacted, { length: 8, bendDeg: 60 });

  const mirrored = mirrorRiggingShape({ length: 8, bendDeg: 60, archHeight: 2, sCurve: 1.5, twistDeg: -90 });
  assert.deepEqual(mirrored, { length: 8, bendDeg: -60, archHeight: 2, sCurve: -1.5, twistDeg: 90 });
});

test('sampleRiggingCurve produces orthonormal frames and exact arch/arc/wave geometry', () => {
  // Vertical arch peak at t=0.5, ends at baseline
  const archNorm = normalizeRiggingShape({ length: 10, archHeight: 3 }, 'truss_horizontal', 4);
  const start = sampleRiggingCurve(archNorm, 0, 0.5, false);
  const mid = sampleRiggingCurve(archNorm, 0.5, 0.5, false);
  const end = sampleRiggingCurve(archNorm, 1, 0.5, false);

  assert.ok(Math.abs(start.pos.y - 0.5) < 1e-4);
  assert.ok(Math.abs(mid.pos.y - 3.5) < 1e-4);
  assert.ok(Math.abs(end.pos.y - 0.5) < 1e-4);

  // Check orthonormality with twist + bend + S-wave combined
  const twisted = normalizeRiggingShape(
    { length: 8, bendDeg: 90, archHeight: 1.5, sCurve: 1.2, twistDeg: 180 },
    'truss_horizontal',
    4
  );
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const s = sampleRiggingCurve(twisted, t, 0.5, false);
    assert.ok(Math.abs(s.tangent.length() - 1) < 1e-4);
    assert.ok(Math.abs(s.normal.length() - 1) < 1e-4);
    assert.ok(Math.abs(s.binormal.length() - 1) < 1e-4);
    assert.ok(Math.abs(s.tangent.dot(s.normal)) < 1e-4);
    assert.ok(Math.abs(s.normal.dot(s.binormal)) < 1e-4);
  }
});

test('buildShapedRiggingGeometries builds valid non-empty geometry for every chord profile', () => {
  const profiles: RiggingProfileId[] = ['box', 'tri', 'ladder', 'heavy'];
  for (const profile of profiles) {
    const norm = normalizeRiggingShape(
      { length: 8, bendDeg: 75, archHeight: 2, twistDeg: 90, taper: 0.7, profile },
      'truss_horizontal',
      4
    );
    const built = buildShapedRiggingGeometries(norm, { verticalBase: false, centerY: 0.5 });
    assert.ok(built.aluGeos.length > 0, `${profile} must produce aluminum geometries`);
    assert.ok(built.steelGeos.length > 0, `${profile} must produce steel spigots`);
    assert.ok(built.brassGeos.length > 0, `${profile} must produce brass locking pins`);
    assert.ok(built.bounds.w > 2 && built.bounds.h > 1.5 && built.bounds.d > 0.5);

    for (const g of [...built.aluGeos, ...built.steelGeos, ...built.brassGeos]) {
      const pos = g.attributes.position;
      assert.ok(pos && pos.count > 0);
      for (let i = 0; i < pos.count; i++) {
        assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)));
      }
      g.dispose();
    }
  }
});

test('getBatchKeyForBlock, getOrBuildBatchedTemplate, and getBlockDimensions handle linear and complex shaped trusses', () => {
  const plainSpan: VoxelBlock = {
    id: 't0',
    type: 'truss_horizontal',
    gx: 0,
    gy: 4,
    gz: 0,
    rotY: 0,
    trussLen: 4,
  };
  assert.equal(getBatchKeyForBlock(plainSpan), 'truss_horizontal_4');

  const curvedSpan: VoxelBlock = {
    ...plainSpan,
    id: 't1',
    rigShape: { length: 10, bendDeg: 120, archHeight: 2.5, profile: 'tri' },
  };
  const key = getBatchKeyForBlock(curvedSpan);
  assert.ok(key && key.includes('__rs_'));
  assert.ok(buildRiggingShapeKey(curvedSpan.rigShape, curvedSpan.type, curvedSpan.trussLen).includes('ptri'));

  const tmpl = getOrBuildBatchedTemplate(curvedSpan);
  assert.ok(tmpl && tmpl.layers.length >= 2);
  assert.ok(tmpl.boxW > 4 && tmpl.boxH > 2 && tmpl.boxD > 1);

  const dims = getBlockDimensions('truss_horizontal', undefined, undefined, {
    spanLength: 4,
    rigShape: curvedSpan.rigShape,
  });
  assert.ok(dims.w > 4 && dims.h > 2);

  // Deform a complex sculptural truss (circle ring)
  const deformedRing: VoxelBlock = {
    id: 'r1',
    type: 'truss_circle_ring',
    gx: 0,
    gy: 6,
    gz: 0,
    rotY: 0,
    rigShape: { scaleX: 1.8, scaleZ: 1.2, archHeight: 1.2, bendDeg: 35 },
  };
  const ringTmpl = getOrBuildBatchedTemplate(deformedRing);
  assert.ok(ringTmpl && ringTmpl.layers.length >= 2);
  assert.ok(ringTmpl.boxW > 5.5, 'scaled circle ring should be wider than default 4.2m');
});
