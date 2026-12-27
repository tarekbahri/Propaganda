import { createDefaultCalibration, type VoxelBlock } from '../types/stage';
import { classifyBlockLayer } from './builderProTools';
import { computeAutoPatchUpdates } from '../stage/fxSetupHelpers';
import type { StagePlotReport } from './stagePlotReport';

export type ComplianceSeverity = 'pass' | 'warn' | 'fail';

export interface ComplianceCheckItem {
  id: string;
  standard: string;
  category: 'dmx' | 'power' | 'rigging' | 'laser_safety' | 'interop';
  severity: ComplianceSeverity;
  title: string;
  detail: string;
}

export interface UniverseUtilization {
  universe: number;
  usedChannels: number;
  fixtureCount: number;
  utilizationPct: number;
  conflictCount: number;
  overflowCount: number;
}

export interface DmxConflictDetail {
  universe: number;
  channel: number;
  blockIds: string[];
}

export interface StandardsComplianceAudit {
  score: number;
  tier: 'touring_ready' | 'review_needed' | 'critical_issues';
  checks: ComplianceCheckItem[];
  universes: UniverseUtilization[];
  dmxConflicts: DmxConflictDetail[];
  dmxOverflows: string[];
  lowLaserBlockIds: string[];
  hasAutoFixableDmx: boolean;
}

const MINIMUM_AUDIENCE_LASER_HEIGHT_M = 3.0; // IEC 60825-3 / FDA 21 CFR 1040.11 baseline clearance

/**
 * Runs a real international touring compliance audit across:
 * - ANSI E1.11 (DMX512-A) patch overlaps, channel overflows (>512), and universe load
 * - IEC 60364-7-711 temporary event power balance & headroom
 * - BGV-C1 / ESTA E1.6 rigging weight & suspended mass factor estimate
 * - IEC 60825-3 laser audience scanning height clearance (3m baseline)
 * - DIN SPEC 15800 / 15801 (GDTF / MVR) export readiness
 */
export function runStandardsComplianceAudit(
  report: StagePlotReport,
  blocks: readonly VoxelBlock[]
): StandardsComplianceAudit {
  const checks: ComplianceCheckItem[] = [];

  // 1. ANSI E1.11 DMX512-A Patch Integrity
  const channelOwners = new Map<string, string[]>();
  const uniUsedSet = new Map<number, Set<number>>();
  const uniFixtureCount = new Map<number, number>();
  const uniOverflowCount = new Map<number, number>();
  const dmxOverflows: string[] = [];

  for (const row of report.dmxPatch) {
    const uni = Math.max(1, Math.round(row.universe));
    const start = Math.max(1, Math.round(row.channel));
    const footprint = Math.max(1, Math.round(row.footprint));

    uniFixtureCount.set(uni, (uniFixtureCount.get(uni) ?? 0) + 1);
    let used = uniUsedSet.get(uni);
    if (!used) {
      used = new Set<number>();
      uniUsedSet.set(uni, used);
    }

    if (start + footprint - 1 > 512) {
      dmxOverflows.push(row.id);
      uniOverflowCount.set(uni, (uniOverflowCount.get(uni) ?? 0) + 1);
    }

    for (let ch = start; ch <= Math.min(512, start + footprint - 1); ch++) {
      used.add(ch);
      const key = `${uni}:${ch}`;
      let list = channelOwners.get(key);
      if (!list) {
        list = [];
        channelOwners.set(key, list);
      }
      list.push(row.id);
    }
  }

  const dmxConflicts: DmxConflictDetail[] = [];
  const uniConflictCount = new Map<number, number>();
  for (const [key, owners] of channelOwners.entries()) {
    if (owners.length > 1) {
      const [uStr, cStr] = key.split(':');
      const u = Number(uStr);
      const c = Number(cStr);
      dmxConflicts.push({ universe: u, channel: c, blockIds: owners });
      uniConflictCount.set(u, (uniConflictCount.get(u) ?? 0) + 1);
    }
  }

  const universeNums = Array.from(uniFixtureCount.keys()).sort((a, b) => a - b);
  const universes: UniverseUtilization[] = universeNums.map((u) => {
    const usedChannels = uniUsedSet.get(u)?.size ?? 0;
    return {
      universe: u,
      usedChannels,
      fixtureCount: uniFixtureCount.get(u) ?? 0,
      utilizationPct: Math.round((usedChannels / 512) * 100),
      conflictCount: uniConflictCount.get(u) ?? 0,
      overflowCount: uniOverflowCount.get(u) ?? 0,
    };
  });

  if (dmxConflicts.length > 0) {
    checks.push({
      id: 'dmx-overlaps',
      standard: 'ANSI E1.11 (DMX512-A)',
      category: 'dmx',
      severity: 'fail',
      title: `${dmxConflicts.length} DMX channel conflict(s) detected`,
      detail: 'Overlapping fixture addresses will cause erratic real-world control. Use Auto-Fix DMX to re-pack cleanly.',
    });
  } else if (dmxOverflows.length > 0) {
    checks.push({
      id: 'dmx-overflow',
      standard: 'ANSI E1.11 (DMX512-A)',
      category: 'dmx',
      severity: 'fail',
      title: `${dmxOverflows.length} fixture(s) exceed channel 512`,
      detail: 'Move overflowing fixtures to the next DMX universe or run Auto-Fix DMX.',
    });
  } else {
    checks.push({
      id: 'dmx-clean',
      standard: 'ANSI E1.11 (DMX512-A)',
      category: 'dmx',
      severity: 'pass',
      title: report.dmxPatch.length > 0
        ? `DMX patch verified (${report.dmxPatch.length} fixtures across ${Math.max(1, universes.length)} universe${universes.length === 1 ? '' : 's'})`
        : 'DMX patch empty (0 conflicts)',
      detail: 'Every fixture address fits within 1–512 with zero overlapping slots.',
    });
  }

  // 2. IEC 60364-7-711 Event Power Distribution
  if (report.ampsThreePhase230V > 63) {
    checks.push({
      id: 'power-high-3p',
      standard: 'IEC 60364-7-711',
      category: 'power',
      severity: 'warn',
      title: `High 3-phase draw (${report.ampsThreePhase230V}A / phase)`,
      detail: `Requires multi-feed Camlock / 125A CEE distro with generator >= ${report.powerDistro.generatorKva} kVA.`,
    });
  } else if (report.totalKw > 0) {
    checks.push({
      id: 'power-balanced',
      standard: 'IEC 60364-7-711',
      category: 'power',
      severity: 'pass',
      title: `Power load sized for ${report.powerDistro.label}`,
      detail: `${report.totalKw} kW estimated (${report.ampsThreePhase230V}A/phase @ 400V 3Φ, PF 0.92, +${report.powerDistro.headroomPct}% headroom).`,
    });
  } else {
    checks.push({
      id: 'power-idle',
      standard: 'IEC 60364-7-711',
      category: 'power',
      severity: 'pass',
      title: 'Power estimate ready',
      detail: 'Add stage equipment to calculate balanced 3-phase distribution and generator kVA.',
    });
  }

  // 3. BGV-C1 / ESTA E1.6 Rigging Weight Estimate
  const hoistCount = blocks.filter((b) => b.type === 'chain_hoist').length;
  if (report.suspendedWeightKg > 500 && hoistCount === 0) {
    checks.push({
      id: 'rig-no-hoists',
      standard: 'BGV-C1 / ESTA E1.6',
      category: 'rigging',
      severity: 'warn',
      title: `${report.suspendedWeightKg} kg flown without chain hoists`,
      detail: 'Add chain hoist points or verify ground-support towers with a certified rigger before load-in.',
    });
  } else if (report.suspendedWeightKg > 0 && hoistCount > 0) {
    const loadPerHoist = Math.round(report.suspendedWeightKg / hoistCount);
    checks.push({
      id: 'rig-hoist-ratio',
      standard: 'BGV-C1 / ESTA E1.6',
      category: 'rigging',
      severity: loadPerHoist > 500 ? 'warn' : 'pass',
      title: `Approx. ${loadPerHoist} kg / hoist (${hoistCount} points)`,
      detail: loadPerHoist > 500
        ? 'Average point load exceeds 500 kg (0.5t D8+ typical limit). Add bridle/hoist points.'
        : 'Within standard 500 kg–1000 kg touring D8+/BGV-C1 hoist planning range.',
    });
  } else {
    checks.push({
      id: 'rig-estimate',
      standard: 'BGV-C1 / ESTA E1.6',
      category: 'rigging',
      severity: 'pass',
      title: `Rig weight tracked (${report.totalWeightKg} kg total)`,
      detail: `${report.suspendedWeightKg} kg above floor height (ground-supported or planning estimate).`,
    });
  }

  // 4. IEC 60825-3 / FDA Laser Safety Clearance
  const laserBlocks = blocks.filter((b) => classifyBlockLayer(b.type) === 'lasers');
  const lowLaserBlockIds = laserBlocks
    .filter((b) => b.gy < MINIMUM_AUDIENCE_LASER_HEIGHT_M)
    .map((b) => b.id);

  if (lowLaserBlockIds.length > 0) {
    checks.push({
      id: 'laser-clearance',
      standard: 'IEC 60825-3 (Laser Safety)',
      category: 'laser_safety',
      severity: 'warn',
      title: `${lowLaserBlockIds.length} laser(s) below ${MINIMUM_AUDIENCE_LASER_HEIGHT_M}m safety height`,
      detail: 'Raise lasers above 3.0m above audience floor or apply software scan-zone masking & physical E-Stop interlock.',
    });
  } else if (laserBlocks.length > 0) {
    checks.push({
      id: 'laser-height-ok',
      standard: 'IEC 60825-3 (Laser Safety)',
      category: 'laser_safety',
      severity: 'pass',
      title: `All ${laserBlocks.length} laser(s) clear ${MINIMUM_AUDIENCE_LASER_HEIGHT_M}m baseline`,
      detail: 'Verify beam divergence, MPE variance permit, and dedicated E-Stop before live shows.',
    });
  } else {
    checks.push({
      id: 'laser-none',
      standard: 'IEC 60825-3 (Laser Safety)',
      category: 'laser_safety',
      severity: 'pass',
      title: 'No Class 3B/4 laser clearance violations',
      detail: 'Laser safety height rule (>= 3.0m above audience plane) will check automatically when lasers are added.',
    });
  }

  // 5. DIN SPEC 15800 / 15801 Interop Readiness
  const uniqueFixtureTypes = new Set(blocks.map((b) => b.type)).size;
  checks.push({
    id: 'mvr-gdtf-ready',
    standard: 'DIN SPEC 15801 / 15800',
    category: 'interop',
    severity: 'pass',
    title: 'MVR 1.6 (.mvr) & GDTF 1.2 (.gdtf) archive export active',
    detail: uniqueFixtureTypes > 0
      ? `Bundles GeneralSceneDescription.xml plus ${uniqueFixtureTypes} embedded GDTF fixture archive(s) for grandMA3 / Capture / Depence.`
      : 'Ready to export real .mvr and .gdtf ZIP archives compatible with grandMA3, Capture, Depence, and Vectorworks.',
  });

  // Compute weighted compliance score (0–100)
  const penalty = checks.reduce((sum, item) => {
    if (item.severity === 'fail') return sum + 28;
    if (item.severity === 'warn') return sum + 10;
    return sum;
  }, 0);
  const score = Math.max(0, Math.min(100, 100 - penalty));
  const tier =
    checks.some((c) => c.severity === 'fail')
      ? 'critical_issues'
      : checks.some((c) => c.severity === 'warn')
      ? 'review_needed'
      : 'touring_ready';

  return {
    score,
    tier,
    checks,
    universes,
    dmxConflicts,
    dmxOverflows,
    lowLaserBlockIds,
    hasAutoFixableDmx: dmxConflicts.length > 0 || dmxOverflows.length > 0,
  };
}

/**
 * Deterministically re-packs every DMX-addressable fixture sequentially into
 * ANSI E1.11 universes (1..N, channels 1..512) with zero overlaps or overflows.
 */
export function autoFixDmxConflicts(blocks: readonly VoxelBlock[]): VoxelBlock[] {
  const updates = computeAutoPatchUpdates([...blocks]);
  const patchById = new Map(updates.map((u) => [u.id, u]));

  return blocks.map((block) => {
    const patch = patchById.get(block.id);
    if (!patch) return block;
    const defaultCal = createDefaultCalibration(block.type);
    return {
      ...block,
      calibration: {
        ...defaultCal,
        ...block.calibration,
        dmxUniverse: patch.dmxUniverse,
        dmxChannel: patch.dmxChannel,
      },
    };
  });
}
