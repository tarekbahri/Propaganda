import test from 'node:test';
import assert from 'node:assert/strict';
import type { ConsoleState, VoxelBlock } from '../types/stage';
import {
  buildEmptyTimecodeShow,
  evaluateTimecodeFrameAtTime,
  loadStoredTimecodeShow,
  type TimecodeShow,
} from './timecodeEngine';

const sampleBaseConsole: ConsoleState = {
  masterPower: true,
  masterDimmer: 1,
  activeGroups: { 1: true, 2: true, 3: true, 4: true },
  dmxGroups: {},
  flamesBurst: true,
  flameCannonHold: false,
  cryoBurst: true,
  sparksBurst: false,
  waterfallPyroActive: true,
  megaSmokeActive: true,
  manualStrobeHold: false,
  manualBlinderHold: false,
  laserOverdriveHold: false,
} as unknown as ConsoleState;

const sampleBlocks: VoxelBlock[] = [
  { id: 'blinder-1', type: 'blinder', gx: -2, gy: 4, gz: 0, rotY: 0 },
  { id: 'blinder-2', type: 'blinder', gx: 2, gy: 4, gz: 0, rotY: 0 },
  { id: 'laser-1', type: 'kvant_spectrum_30', gx: 0, gy: 5, gz: 0, rotY: 0 },
];

test('buildEmptyTimecodeShow and loadStoredTimecodeShow start empty with zero cues', () => {
  const empty = buildEmptyTimecodeShow();
  assert.equal(empty.cues.length, 0);
  assert.equal(empty.markers?.length ?? 0, 0);

  const loaded = loadStoredTimecodeShow('nonexistent_project_id');
  assert.equal(loaded.cues.length, 0);
  assert.equal(loaded.markers?.length ?? 0, 0);
});

test('strictBlankStage keeps stage completely OFF when timeline is empty', () => {
  const show = buildEmptyTimecodeShow();
  const frame = evaluateTimecodeFrameAtTime(show, 0, sampleBaseConsole, sampleBlocks, {
    strictBlankStage: true,
  });

  assert.equal(frame.patch.masterPower, false);
  assert.equal(frame.patch.flamesBurst, false);
  assert.equal(frame.patch.cryoBurst, false);
  assert.equal(frame.patch.waterfallPyroActive, false);
  assert.equal(frame.patch.megaSmokeActive, false);
  assert.equal(frame.blockFxOverrides['blinder-1']?.enabled, false);
  assert.equal(frame.blockFxOverrides['blinder-2']?.enabled, false);
  assert.equal(frame.blockFxOverrides['laser-1']?.enabled, false);
});

test('strictBlankStage fires a placed unit cue ONLY while playhead crosses its span', () => {
  const show: TimecodeShow = {
    ...buildEmptyTimecodeShow(),
    cues: [
      {
        id: 'b1-cue',
        timeSec: 5,
        durationSec: 3,
        track: 'lighting',
        action: 'console_patch',
        label: 'Blinder 1 Hit',
        color: '#f59e0b',
        targetBlockId: 'blinder-1',
        pieceFx: { enabled: true, lightMode: 'blinder', intensityMul: 1 },
      },
    ],
  };

  // Before playhead reaches cue (0s): everything OFF
  const before = evaluateTimecodeFrameAtTime(show, 0, sampleBaseConsole, sampleBlocks, {
    strictBlankStage: true,
  });
  assert.equal(before.patch.masterPower, false);
  assert.equal(before.blockFxOverrides['blinder-1']?.enabled, false);
  assert.equal(before.blockFxOverrides['blinder-2']?.enabled, false);
  assert.equal(before.blockFxOverrides['laser-1']?.enabled, false);

  // While playhead is over cue (6s): ONLY blinder-1 ON; siblings & lasers stay OFF
  const during = evaluateTimecodeFrameAtTime(show, 6, sampleBaseConsole, sampleBlocks, {
    strictBlankStage: true,
  });
  assert.equal(during.patch.masterPower, true);
  assert.equal(during.blockFxOverrides['blinder-1']?.enabled, true);
  assert.equal(during.blockFxOverrides['blinder-2']?.enabled, false);
  assert.equal(during.blockFxOverrides['laser-1']?.enabled, false);

  // After playhead leaves cue (9s): everything OFF again
  const after = evaluateTimecodeFrameAtTime(show, 9, sampleBaseConsole, sampleBlocks, {
    strictBlankStage: true,
  });
  assert.equal(after.patch.masterPower, false);
  assert.equal(after.blockFxOverrides['blinder-1']?.enabled, false);
  assert.equal(after.blockFxOverrides['blinder-2']?.enabled, false);
  assert.equal(after.blockFxOverrides['laser-1']?.enabled, false);
});

test('strictBlankStage turns channel cue ON only during its span and keeps other categories OFF', () => {
  const show: TimecodeShow = {
    ...buildEmptyTimecodeShow(),
    cues: [
      {
        id: 'light-chan',
        timeSec: 2,
        durationSec: 2,
        track: 'lighting',
        action: 'color_palette',
        label: 'Cyan Ice',
        color: '#06b6d4',
        value: 'cyan',
      },
    ],
  };

  const before = evaluateTimecodeFrameAtTime(show, 1, sampleBaseConsole, sampleBlocks, {
    strictBlankStage: true,
  });
  assert.equal(before.patch.masterPower, false);
  assert.equal(before.blockFxOverrides['blinder-1']?.enabled, false);
  assert.equal(before.blockFxOverrides['laser-1']?.enabled, false);

  const during = evaluateTimecodeFrameAtTime(show, 3, sampleBaseConsole, sampleBlocks, {
    strictBlankStage: true,
  });
  assert.equal(during.patch.masterPower, true);
  assert.equal(during.blockFxOverrides['blinder-1'], undefined); // allowed ON by lighting channel cue
  assert.equal(during.blockFxOverrides['blinder-2'], undefined);
  assert.equal(during.blockFxOverrides['laser-1']?.enabled, false); // lasers stay OFF

  const after = evaluateTimecodeFrameAtTime(show, 5, sampleBaseConsole, sampleBlocks, {
    strictBlankStage: true,
  });
  assert.equal(after.patch.masterPower, false);
  assert.equal(after.blockFxOverrides['blinder-1']?.enabled, false);
  assert.equal(after.blockFxOverrides['laser-1']?.enabled, false);
});
