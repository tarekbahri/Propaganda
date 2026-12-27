import test from 'node:test';
import assert from 'node:assert/strict';
import type { ConsoleState } from '../types/stage';
import {
  TIMECODE_STORAGE_KEY,
  batchPatchTimelineCues,
  buildPresetFestivalIntroShow,
  duplicateOrPasteTimelineCues,
  evaluateTimecodeFrameAtTime,
  getCueRowKey,
  getTimecodeStorageKey,
  isCueLockedInShow,
  isCueRowActiveInShow,
  isTrackRowActiveInShow,
  isTrackRowLockedInShow,
  parseTimecodeShowJson,
  type TimecodeShow,
  type TimelineCue,
} from './timecodeEngine';

const sampleBase = {
  masterPower: true,
  masterDimmer: 1,
  activeGroups: {
    allLasers: true,
    ivlCurtains: true,
    skyLasers: true,
    beamBars: true,
    movingHeads: true,
    ledWall: true,
  },
  dmxGroups: { A: true, B: true, C: true, D: true },
} as unknown as ConsoleState;

function makeTwoLaserShow(overrides: Partial<TimecodeShow> = {}): TimecodeShow {
  const cues: TimelineCue[] = [
    {
      id: 'c-l1',
      timeSec: 0,
      durationSec: 4,
      track: 'lasers',
      action: 'console_patch',
      label: 'L1 Beam',
      color: '#22d3ee',
      targetBlockId: 'laser-1',
      pieceFx: { enabled: true, laserPattern: 'fan' },
    },
    {
      id: 'c-l2',
      timeSec: 0,
      durationSec: 4,
      track: 'lasers',
      action: 'console_patch',
      label: 'L2 Tunnel',
      color: '#22d3ee',
      targetBlockId: 'laser-2',
      pieceFx: { enabled: true, laserPattern: 'tunnel' },
    },
    {
      id: 'c-cam',
      timeSec: 0,
      durationSec: 4,
      track: 'camera',
      action: 'camera',
      label: 'Front',
      color: '#a78bfa',
      value: 'front',
    },
  ];
  return {
    ...buildPresetFestivalIntroShow(),
    cues,
    mutedTracks: [],
    soloTracks: [],
    lockedTracks: [],
    mutedZoneKeys: [],
    ...overrides,
  };
}

test('getCueRowKey matches track header keys for fixture, channel, and system rows', () => {
  assert.equal(getCueRowKey({ track: 'lasers', targetBlockId: 'laser-1' }), 'laser-1');
  assert.equal(getCueRowKey({ track: 'lasers' }), 'zone:lasers');
  assert.equal(getCueRowKey({ track: 'camera' }), 'camera');
  assert.equal(getCueRowKey({ track: 'master' }), 'master');
});

test('per-fixture mute affects only the targeted fixture row and leaves siblings active', () => {
  const show = makeTwoLaserShow({ mutedRowKeys: ['laser-1'] });
  assert.equal(isCueRowActiveInShow(show, show.cues[0]), false);
  assert.equal(isCueRowActiveInShow(show, show.cues[1]), true);
  assert.equal(isTrackRowActiveInShow(show, 'laser-1', 'lasers'), false);
  assert.equal(isTrackRowActiveInShow(show, 'laser-2', 'lasers'), true);

  const frame = evaluateTimecodeFrameAtTime(show, 1, sampleBase);
  assert.equal(frame.blockFxOverrides['laser-1']?.enabled, false);
  assert.equal(frame.blockFxOverrides['laser-2']?.enabled, true);
});

test('per-fixture solo isolates only the soloed fixture row', () => {
  const show = makeTwoLaserShow({ soloRowKeys: ['laser-2'] });
  assert.equal(isCueRowActiveInShow(show, show.cues[0]), false);
  assert.equal(isCueRowActiveInShow(show, show.cues[1]), true);
  assert.equal(isCueRowActiveInShow(show, show.cues[2]), false);

  const frame = evaluateTimecodeFrameAtTime(show, 1, sampleBase);
  assert.equal(frame.blockFxOverrides['laser-1']?.enabled, false);
  assert.equal(frame.blockFxOverrides['laser-2']?.enabled, true);
});

test('per-fixture lock protects only the locked fixture in batch patch and duplicate helpers', () => {
  const show = makeTwoLaserShow({ lockedRowKeys: ['laser-1'] });
  assert.equal(isCueLockedInShow(show, show.cues[0]), true);
  assert.equal(isCueLockedInShow(show, show.cues[1]), false);
  assert.equal(isTrackRowLockedInShow(show, 'laser-1', 'lasers'), true);
  assert.equal(isTrackRowLockedInShow(show, 'laser-2', 'lasers'), false);

  const patched = batchPatchTimelineCues(show, ['c-l1', 'c-l2'], (c) => ({
    ...c,
    timeSec: c.timeSec + 2,
  }));
  assert.equal(patched.cues.find((c) => c.id === 'c-l1')?.timeSec, 0);
  assert.equal(patched.cues.find((c) => c.id === 'c-l2')?.timeSec, 2);

  const dup = duplicateOrPasteTimelineCues(show, [show.cues[0], show.cues[1]], 6);
  assert.equal(dup.createdIds.length, 1);
  const created = dup.show.cues.find((c) => c.id === dup.createdIds[0]);
  assert.equal(created?.targetBlockId, 'laser-2');
});

test('parseTimecodeShowJson round-trips mutedRowKeys, soloRowKeys, and lockedRowKeys', () => {
  const raw = JSON.stringify(
    makeTwoLaserShow({
      mutedRowKeys: ['laser-1'],
      soloRowKeys: ['laser-2'],
      lockedRowKeys: ['camera'],
    })
  );
  const parsed = parseTimecodeShowJson(raw);
  assert.ok(parsed);
  assert.deepEqual(parsed.mutedRowKeys, ['laser-1']);
  assert.deepEqual(parsed.soloRowKeys, ['laser-2']);
  assert.deepEqual(parsed.lockedRowKeys, ['camera']);
});

test('getTimecodeStorageKey scopes storage keys per project and sanitizes ids', () => {
  assert.equal(getTimecodeStorageKey(null), TIMECODE_STORAGE_KEY);
  assert.equal(getTimecodeStorageKey(''), TIMECODE_STORAGE_KEY);
  assert.equal(getTimecodeStorageKey('proj_abc-123'), `${TIMECODE_STORAGE_KEY}::proj_abc-123`);
  assert.equal(
    getTimecodeStorageKey('proj/with spaces:1'),
    `${TIMECODE_STORAGE_KEY}::proj_with_spaces_1`
  );
  assert.notEqual(getTimecodeStorageKey('proj-a'), getTimecodeStorageKey('proj-b'));
});
