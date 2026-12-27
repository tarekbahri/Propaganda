import test from 'node:test';
import assert from 'node:assert/strict';
import type { VoxelBlock } from '../types/stage';
import {
  applyUniversalCuePatch,
  buildFixtureSections,
  extractStageTimecodeTracks,
  getBaseLabelForTrack,
  resolveCueTargetIdsForScope,
  type TimecodeShow,
  type TimelineCue,
} from './timecodeEngine';

function makeBlock(id: string, type: VoxelBlock['type'], gx: number): VoxelBlock {
  return {
    id,
    type,
    gx,
    gy: 4,
    gz: 0,
    rotY: 0,
  };
}

function makeShowWith18BlindersAndOthers(): {
  blocks: VoxelBlock[];
  show: TimecodeShow;
} {
  const blocks: VoxelBlock[] = [];
  const cues: TimelineCue[] = [];

  // 18 blinders
  for (let i = 1; i <= 18; i++) {
    const id = `blinder-${i}`;
    blocks.push(makeBlock(id, 'blinder', i));
    cues.push({
      id: `cue-b-${i}`,
      timeSec: 2,
      durationSec: 3,
      track: 'lighting',
      action: 'console_patch',
      label: `Blinder #${i}`,
      color: '#f59e0b',
      targetBlockId: id,
      pieceFx: { enabled: true, lightMode: 'blinder', intensityMul: 1 },
    });
  }

  // 2 moving heads (same lighting category, DIFFERENT blockType)
  for (let i = 1; i <= 2; i++) {
    const id = `mover-${i}`;
    blocks.push(makeBlock(id, 'beam_mover', i));
    cues.push({
      id: `cue-m-${i}`,
      timeSec: 4,
      durationSec: 2,
      track: 'lighting',
      action: 'console_patch',
      label: `Mover #${i}`,
      color: '#f59e0b',
      targetBlockId: id,
      pieceFx: { enabled: true, lightMode: 'beam', intensityMul: 1 },
    });
  }

  // 2 lasers
  for (let i = 1; i <= 2; i++) {
    const id = `laser-${i}`;
    blocks.push(makeBlock(id, 'kvant_spectrum_30', i));
    cues.push({
      id: `cue-l-${i}`,
      timeSec: 0,
      durationSec: 5,
      track: 'lasers',
      action: 'console_patch',
      label: `Laser #${i}`,
      color: '#22d3ee',
      targetBlockId: id,
      pieceFx: { enabled: true, laserPattern: 'fan' },
    });
  }

  return {
    blocks,
    show: {
      v: 1,
      name: '18 Blinders Festival',
      bpm: 128,
      durationSec: 32,
      cues,
    },
  };
}

test('buildFixtureSections groups 18 identical blinders separately from movers and lasers', () => {
  const { blocks, show } = makeShowWith18BlindersAndOthers();
  const tracks = extractStageTimecodeTracks(blocks);
  const sections = buildFixtureSections(tracks, show);

  const blinderSection = sections.find((s) => s.blockType === 'blinder');
  assert.ok(blinderSection);
  assert.equal(blinderSection.tracks.length, 18);
  assert.equal(blinderSection.blockIds.length, 18);
  assert.equal(blinderSection.cueCount, 18);
  assert.equal(getBaseLabelForTrack(blinderSection.tracks[0]), blinderSection.label);

  const moverSection = sections.find((s) => s.blockType === 'beam_mover');
  assert.ok(moverSection);
  assert.equal(moverSection.tracks.length, 2);

  const laserSection = sections.find((s) => s.blockType === 'kvant_spectrum_30');
  assert.ok(laserSection);
  assert.equal(laserSection.tracks.length, 2);
});

test('resolveCueTargetIdsForScope accurately resolves single, selected, same_type, same_category, and all', () => {
  const { blocks, show } = makeShowWith18BlindersAndOthers();
  const stageTracks = extractStageTimecodeTracks(blocks);

  // Lock blinder #3 so we verify locked fixtures are protected automatically
  const lockedShow: TimecodeShow = {
    ...show,
    lockedRowKeys: ['blinder-3'],
  };

  assert.deepEqual(
    resolveCueTargetIdsForScope({
      activeCueId: 'cue-b-1',
      selectedCueIds: ['cue-b-1'],
      show: lockedShow,
      stageTracks,
      scope: 'single',
    }),
    ['cue-b-1']
  );

  // same_type hits 17 unlocked blinders (skips blinder-3, excludes movers & lasers!)
  const sameType = resolveCueTargetIdsForScope({
    activeCueId: 'cue-b-1',
    selectedCueIds: ['cue-b-1'],
    show: lockedShow,
    stageTracks,
    scope: 'same_type',
  });
  assert.equal(sameType.length, 17);
  assert.ok(!sameType.includes('cue-b-3'));
  assert.ok(!sameType.includes('cue-m-1'));
  assert.ok(!sameType.includes('cue-l-1'));

  // same_category hits 17 unlocked blinders + 2 movers = 19 (excludes lasers!)
  const sameCat = resolveCueTargetIdsForScope({
    activeCueId: 'cue-b-1',
    selectedCueIds: ['cue-b-1'],
    show: lockedShow,
    stageTracks,
    scope: 'same_category',
  });
  assert.equal(sameCat.length, 19);
  assert.ok(!sameCat.includes('cue-l-1'));

  // selected hits only selected unlocked cues
  const selected = resolveCueTargetIdsForScope({
    activeCueId: 'cue-b-1',
    selectedCueIds: ['cue-b-1', 'cue-b-2', 'cue-b-3'],
    show: lockedShow,
    stageTracks,
    scope: 'selected',
  });
  assert.deepEqual(selected.sort(), ['cue-b-1', 'cue-b-2']);

  // all hits 21 unlocked cues (17 blinders + 2 movers + 2 lasers)
  const all = resolveCueTargetIdsForScope({
    activeCueId: 'cue-b-1',
    selectedCueIds: ['cue-b-1'],
    show: lockedShow,
    stageTracks,
    scope: 'all',
  });
  assert.equal(all.length, 21);
});

test('applyUniversalCuePatch updates duration, fades, and FX across all 18 blinders and auto-expands show duration', () => {
  const { blocks, show } = makeShowWith18BlindersAndOthers();
  const stageTracks = extractStageTimecodeTracks(blocks);
  const targetIds = resolveCueTargetIdsForScope({
    activeCueId: 'cue-b-1',
    selectedCueIds: ['cue-b-1'],
    show,
    stageTracks,
    scope: 'same_type',
  });

  const { show: nextShow, updatedCues } = applyUniversalCuePatch(show, targetIds, (c) => ({
    ...c,
    timeSec: 10,
    durationSec: 40,
    fadeSec: 1.5,
    fadeOutSec: 2.0,
    pieceFx: {
      ...(c.pieceFx ?? {}),
      intensityMul: 1.5,
      color: '#ff0066',
    },
  }));

  assert.equal(updatedCues.length, 18);
  assert.equal(nextShow.durationSec, 50); // auto-expanded for 10 + 40 = 50s
  for (let i = 1; i <= 18; i++) {
    const c = nextShow.cues.find((x) => x.id === `cue-b-${i}`);
    assert.ok(c);
    assert.equal(c.timeSec, 10);
    assert.equal(c.durationSec, 40);
    assert.equal(c.fadeSec, 1.5);
    assert.equal(c.fadeOutSec, 2.0);
    assert.equal(c.pieceFx?.intensityMul, 1.5);
    assert.equal(c.pieceFx?.color, '#ff0066');
  }
  // Movers and lasers stay untouched!
  assert.equal(nextShow.cues.find((x) => x.id === 'cue-m-1')?.durationSec, 2);
  assert.equal(nextShow.cues.find((x) => x.id === 'cue-l-1')?.durationSec, 5);
});
