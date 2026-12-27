import test from 'node:test';
import assert from 'node:assert/strict';
import type { ConsoleState } from '../types/stage';
import {
  evaluateActiveTimelineStateAtTime,
  formatSmpteTimecode,
  parseTimecodeShowJson,
  sanitizePieceFxForCategory,
  snapTimeWithTargets,
  type TimecodeShow,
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

test('formatSmpteTimecode supports 24, 25, 30, and 29.97 drop-frame', () => {
  assert.equal(formatSmpteTimecode(0, 24), '00:00:00:00');
  assert.equal(formatSmpteTimecode(1.5, 24), '00:00:01:12');
  assert.equal(formatSmpteTimecode(1.4, 25), '00:00:01:10');
  assert.equal(formatSmpteTimecode(10.5, 30), '00:00:10:15');
  assert.equal(formatSmpteTimecode(0, 29.97), '00:00:00;00');
  // 29.97DF uses semicolon separator and drops frames 00 & 01 at non-10th minute mark
  assert.match(formatSmpteTimecode(60.06, 29.97), /^00:01:00;0[2-9]$/);
});

test('parseTimecodeShowJson round-trips smpteFps safely', () => {
  const show: TimecodeShow = {
    v: 1,
    name: 'FPS Show',
    bpm: 128,
    durationSec: 32,
    smpteFps: 29.97,
    cues: [],
  };
  const parsed = parseTimecodeShowJson(JSON.stringify(show));
  assert.ok(parsed);
  assert.equal(parsed.smpteFps, 29.97);

  const invalid = parseTimecodeShowJson(JSON.stringify({ ...show, smpteFps: 99 }));
  assert.ok(invalid);
  assert.equal(invalid.smpteFps, undefined);
});

test('sanitizePieceFxForCategory clears incompatible fixture fields', () => {
  const fx = {
    enabled: true,
    color: '#00f0ff',
    laserPattern: 'tunnel' as const,
    chop: true,
    lightMode: 'strobe' as const,
    pyroMode: 'active' as const,
  };
  const lightOnly = sanitizePieceFxForCategory(fx, 'light');
  assert.ok(lightOnly);
  assert.equal(lightOnly.laserPattern, undefined);
  assert.equal(lightOnly.chop, undefined);
  assert.equal(lightOnly.pyroMode, undefined);
  assert.equal(lightOnly.lightMode, 'strobe');
  assert.equal(lightOnly.color, '#00f0ff');

  const pyroOnly = sanitizePieceFxForCategory(fx, 'pyro');
  assert.ok(pyroOnly);
  assert.equal(pyroOnly.laserPattern, undefined);
  assert.equal(pyroOnly.lightMode, undefined);
  assert.equal(pyroOnly.pyroMode, 'active');
});

test('evaluateActiveTimelineStateAtTime smoothly fades global dimmer on fade-in and fade-out', () => {
  const show: TimecodeShow = {
    v: 1,
    name: 'Fade Test',
    bpm: 120,
    durationSec: 20,
    cues: [
      {
        id: 'g1',
        timeSec: 0,
        durationSec: 4,
        fadeSec: 2,
        fadeOutSec: 1,
        track: 'master',
        action: 'console_patch',
        label: 'Master Fade',
        color: '#34d399',
        consolePatch: {
          masterPower: true,
          masterDimmer: 1,
        },
      },
    ],
  };

  // Midpoint of 2s fade-in -> ~0.5
  const fadeInMid = evaluateActiveTimelineStateAtTime(show, 1.0, sampleBase);
  assert.equal(fadeInMid.patch.masterDimmer, 0.5);

  // Full sustain -> 1.0
  const sustain = evaluateActiveTimelineStateAtTime(show, 2.5, sampleBase);
  assert.equal(sustain.patch.masterDimmer, 1);

  // Midpoint of 1s fade-out (ends at 4s) -> ~0.5
  const fadeOutMid = evaluateActiveTimelineStateAtTime(show, 3.5, sampleBase);
  assert.equal(fadeOutMid.patch.masterDimmer, 0.5);
});

test('snapTimeWithTargets snaps magnetically to cue edges/markers before beat grid', () => {
  // 120 BPM => beat = 0.5s; target marker at 1.18s should win over 1.0s grid when cursor is at 1.12s
  assert.equal(snapTimeWithTargets(1.12, 120, 'beat', [1.18], 0.22), 1.18);
  // Far from targets => snaps to beat grid
  assert.equal(snapTimeWithTargets(2.41, 120, 'beat', [1.18], 0.22), 2.5);
  // Snap off => raw rounded
  assert.equal(snapTimeWithTargets(2.41, 120, 'off', [1.18], 0.22), 2.41);
});
