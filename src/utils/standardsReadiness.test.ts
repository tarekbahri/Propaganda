import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { createDefaultCalibration, type VoxelBlock } from '../types/stage';
import { buildStagePlotReport } from './stagePlotReport';
import { DEFAULT_FOCUS_POINTS } from './focusPoints';
import {
  buildGdtfArchive,
  buildMvrArchive,
  parseIndustryStageFile,
} from './mvrArchive';
import {
  autoFixDmxConflicts,
  runStandardsComplianceAudit,
} from './standardsAudit';
import {
  DEFAULT_SACN_CONFIG,
  buildSacnPacket,
} from './showControlProtocols';
import { buildLocalHardwareBridgeScript } from './dmxBridgeScript';

test('MVR 1.6 ZIP archive bundles GeneralSceneDescription.xml + embedded GDTF archives and round-trips yaw rotation', async () => {
  const blocks: VoxelBlock[] = [
    { id: 'lsr_1', type: 'kvant_spectrum', gx: -4, gy: 4.5, gz: -6, rotY: 45 },
    { id: 'bm_1', type: 'beam_mover', gx: 3, gy: 5, gz: -4, rotY: -30 },
  ];
  const report = buildStagePlotReport({
    blocks,
    projectName: 'Global Arena 2026',
    djName: 'Touring Artist',
  });

  const archive = await buildMvrArchive(report, blocks, DEFAULT_FOCUS_POINTS.slice(0, 2));
  assert.ok(archive.fileName.endsWith('.mvr'));
  assert.equal(archive.fixtureCount, 2);
  assert.equal(archive.fixtureTypeCount, 2);

  // Confirm real ZIP contents
  const zip = await JSZip.loadAsync(archive.bytes);
  assert.ok(zip.file('GeneralSceneDescription.xml'));
  assert.ok(zip.file('CDBPRO@kvant_spectrum.gdtf'));
  assert.ok(zip.file('CDBPRO@beam_mover.gdtf'));

  // Round-trip import via binary parser
  const imported = await parseIndustryStageFile(archive.fileName, archive.bytes);
  assert.equal(imported.archiveFormat, 'mvr_zip');
  assert.equal(imported.embeddedGdtfCount, 2);
  assert.equal(imported.importedCount, 2);
  assert.equal(imported.blocks[0].gx, -4);
  assert.ok(Math.abs((imported.blocks[0].rotY ?? 0) - 45) < 0.2);
  assert.ok(Math.abs((imported.blocks[1].rotY ?? 0) - -30) < 0.2);
});

test('GDTF 1.2 ZIP archive contains description.xml and imports back cleanly', async () => {
  const gdtf = await buildGdtfArchive({
    type: 'beam_mover',
    label: 'Pro Beam 350',
    dmxFootprint: 11,
  });
  assert.equal(gdtf.fileName, 'CDBPRO@beam_mover.gdtf');
  const zip = await JSZip.loadAsync(gdtf.bytes);
  const desc = await zip.file('description.xml')?.async('string');
  assert.ok(desc?.includes('<GDTF DataVersion="1.2">'));

  const imported = await parseIndustryStageFile(gdtf.fileName, gdtf.bytes);
  assert.equal(imported.archiveFormat, 'gdtf_zip');
  assert.equal(imported.importedCount, 1);
  assert.equal(imported.blocks[0].type, 'beam_mover');
  assert.ok(imported.warnings.some((w) => w.includes('11 DMX channel')));
});

test('runStandardsComplianceAudit detects DMX overlaps, low lasers, and autoFixDmxConflicts resolves them cleanly', () => {
  const blocks: VoxelBlock[] = [
    {
      id: 'fx_a',
      type: 'beam_mover',
      gx: -2,
      gy: 5,
      gz: -4,
      rotY: 0,
      calibration: {
        ...createDefaultCalibration('beam_mover'),
        dmxUniverse: 1,
        dmxChannel: 1,
      },
    },
    {
      id: 'fx_b',
      type: 'beam_mover',
      gx: 2,
      gy: 5,
      gz: -4,
      rotY: 0,
      calibration: {
        ...createDefaultCalibration('beam_mover'),
        dmxUniverse: 1,
        dmxChannel: 8,
      },
    },
    {
      id: 'lsr_low',
      type: 'kvant_spectrum',
      gx: 0,
      gy: 1.5, // Below 3.0m safety baseline
      gz: -3,
      rotY: 0,
    },
  ];

  const report = buildStagePlotReport({ blocks, projectName: 'Audit Test', djName: 'DJ' });
  const audit = runStandardsComplianceAudit(report, blocks);
  assert.ok(audit.dmxConflicts.length > 0);
  assert.equal(audit.hasAutoFixableDmx, true);
  assert.equal(audit.tier, 'critical_issues');
  assert.deepEqual(audit.lowLaserBlockIds, ['lsr_low']);

  // Auto-fix DMX patch and raise laser to >= 3.0m
  const fixedBlocks = autoFixDmxConflicts(blocks).map((b) =>
    b.id === 'lsr_low' ? { ...b, gy: 3.5 } : b
  );
  const fixedReport = buildStagePlotReport({ blocks: fixedBlocks, projectName: 'Audit Test', djName: 'DJ' });
  const fixedAudit = runStandardsComplianceAudit(fixedReport, fixedBlocks);
  assert.equal(fixedAudit.dmxConflicts.length, 0);
  assert.equal(fixedAudit.dmxOverflows.length, 0);
  assert.equal(fixedAudit.lowLaserBlockIds.length, 0);
  assert.equal(fixedAudit.tier, 'touring_ready');
  assert.equal(fixedAudit.score, 100);
});

test('buildSacnPacket encodes ANSI E1.31 638-byte frame accurately', () => {
  const slots = new Uint8Array([255, 100, 50, 25]);
  const pkt = buildSacnPacket({ ...DEFAULT_SACN_CONFIG, universe: 5, priority: 120 }, slots, 9);
  assert.equal(pkt.length, 638);
  assert.equal(String.fromCharCode(...pkt.slice(4, 13)), 'ASC-E1.17');
  assert.equal(pkt[108], 120); // Priority
  assert.equal(pkt[111], 9); // Sequence
  assert.equal((pkt[113] << 8) | pkt[114], 5); // Universe 5
  assert.equal(pkt[125], 0x00); // DMX Start code
  assert.equal(pkt[126], 255);
  assert.equal(pkt[129], 25);
});

test('buildLocalHardwareBridgeScript emits valid Art-Net 4 and sACN UDP bridge code', () => {
  const script = buildLocalHardwareBridgeScript();
  assert.ok(script.includes('ARTNET_PORT = 6454'));
  assert.ok(script.includes('SACN_PORT = 5568'));
  assert.ok(script.includes('ASC-E1.17'));
  assert.ok(script.includes('WebSocketServer'));
});
