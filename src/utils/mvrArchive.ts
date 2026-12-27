import JSZip from 'jszip';
import {
  CATALOG_ITEMS,
  createDefaultCalibration,
  type BlockType,
  type VoxelBlock,
} from '../types/stage';
import type { StagePlotReport } from './stagePlotReport';
import type { FocusPoint } from './focusPoints';
import {
  buildGdtfFixtureTypeXml,
  buildMvrSceneDescriptionXml,
  parseDmxPatchCsvToBlocks,
  parseMvrXmlToBlocks,
  type ImportedPatchResult,
} from './mvrInterop';

export interface MvrArchiveBuildResult {
  blob: Blob;
  bytes: Uint8Array;
  fileName: string;
  fixtureTypeCount: number;
  fixtureCount: number;
}

export interface GdtfArchiveBuildResult {
  blob: Blob;
  bytes: Uint8Array;
  fileName: string;
}

export interface ArchiveImportResult extends ImportedPatchResult {
  archiveFormat: 'mvr_zip' | 'gdtf_zip' | 'mvr_xml' | 'csv';
  embeddedGdtfCount: number;
  warnings: string[];
}

const VALID_TYPES = new Set<string>(CATALOG_ITEMS.map((c) => c.type));
const LABEL_TO_TYPE = new Map<string, BlockType>();
for (const c of CATALOG_ITEMS) {
  LABEL_TO_TYPE.set(c.type.toLowerCase(), c.type);
  if (c.label) LABEL_TO_TYPE.set(c.label.toLowerCase(), c.type);
  if (c.shortLabel) LABEL_TO_TYPE.set(c.shortLabel.toLowerCase(), c.type);
}

function sanitizeArchiveBaseName(name: string): string {
  return (name || 'cdbpro-stage')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'cdbpro-stage';
}

function resolveGdtfBlockType(token: string): BlockType {
  const clean = token.trim().toLowerCase();
  if (VALID_TYPES.has(clean)) return clean as BlockType;
  const hit = LABEL_TO_TYPE.get(clean);
  if (hit) return hit;
  if (clean.includes('laser') || clean.includes('kvant')) return 'kvant_spectrum';
  if (clean.includes('blinder') || clean.includes('strobe')) return 'blinder';
  if (clean.includes('wash')) return 'wash_mover';
  if (clean.includes('truss')) return 'truss_horizontal';
  if (clean.includes('led') || clean.includes('wall')) return 'led_wall';
  if (clean.includes('sub')) return 'subwoofer';
  return 'beam_mover';
}

/**
 * Generates a DIN SPEC 15800 (GDTF 1.2) compliant `.gdtf` ZIP archive
 * containing `description.xml` at the archive root.
 */
export async function buildGdtfArchive(options: {
  type: BlockType;
  label: string;
  dmxFootprint?: number;
  panMinDeg?: number;
  panMaxDeg?: number;
  tiltMinDeg?: number;
  tiltMaxDeg?: number;
}): Promise<GdtfArchiveBuildResult> {
  const zip = new JSZip();
  const xml = buildGdtfFixtureTypeXml(options);
  zip.file('description.xml', xml);
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return {
    bytes: copy,
    blob: new Blob([copy], { type: 'application/octet-stream' }),
    fileName: `CDBPRO@${options.type}.gdtf`,
  };
}

/**
 * Generates a DIN SPEC 15801 (MVR 1.6) compliant `.mvr` ZIP archive containing:
 * - `GeneralSceneDescription.xml` at archive root
 * - Embedded `CDBPRO@<type>.gdtf` fixture archives for every unique fixture type on stage
 * Directly importable by grandMA3, Capture, Depence R3/R4, Vectorworks Spotlight & WYSIWYG.
 */
export async function buildMvrArchive(
  report: StagePlotReport,
  blocks: readonly VoxelBlock[],
  focusPoints: readonly FocusPoint[] = []
): Promise<MvrArchiveBuildResult> {
  const zip = new JSZip();
  const sceneXml = buildMvrSceneDescriptionXml(report, blocks, focusPoints);
  zip.file('GeneralSceneDescription.xml', sceneXml);

  // Deduplicate fixture types and embed their GDTF 1.2 archives inside the MVR container
  const uniqueTypes = new Map<BlockType, { label: string; footprint: number }>();
  const patchById = new Map(report.dmxPatch.map((p) => [p.id, p]));
  for (const b of blocks) {
    if (uniqueTypes.has(b.type)) continue;
    const patch = patchById.get(b.id);
    uniqueTypes.set(b.type, {
      label: patch?.label ?? b.type.replace(/_/g, ' ').toUpperCase(),
      footprint: patch?.footprint ?? 16,
    });
  }

  for (const [type, meta] of uniqueTypes.entries()) {
    const gdtf = await buildGdtfArchive({
      type,
      label: meta.label,
      dmxFootprint: meta.footprint,
    });
    zip.file(gdtf.fileName, gdtf.bytes);
  }

  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return {
    bytes: copy,
    blob: new Blob([copy], { type: 'application/octet-stream' }),
    fileName: `${sanitizeArchiveBaseName(report.projectName)}.mvr`,
    fixtureTypeCount: uniqueTypes.size,
    fixtureCount: blocks.length,
  };
}

function isZipSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  );
}

/**
 * Parses a real binary `.mvr` ZIP archive, `.gdtf` ZIP archive, raw MVR `.xml`,
 * or DMX Patch `.csv` into CDBPRO `VoxelBlock[]` entries.
 */
export async function parseIndustryStageFile(
  fileName: string,
  rawBytes: Uint8Array
): Promise<ArchiveImportResult> {
  const lower = fileName.toLowerCase();
  const warnings: string[] = [];

  if (isZipSignature(rawBytes) || lower.endsWith('.mvr') || lower.endsWith('.gdtf')) {
    if (isZipSignature(rawBytes)) {
      const zip = await JSZip.loadAsync(rawBytes);
      const entryNames = Object.keys(zip.files);
      const sceneEntry = entryNames.find((n) => n.toLowerCase().endsWith('generalscenedescription.xml'));
      const gdtfEntries = entryNames.filter((n) => n.toLowerCase().endsWith('.gdtf'));

      if (sceneEntry) {
        const xmlText = await zip.files[sceneEntry].async('string');
        const parsed = parseMvrXmlToBlocks(xmlText);
        if (parsed.skippedCount > 0) {
          warnings.push(`Skipped ${parsed.skippedCount} incomplete MVR fixture node(s).`);
        }
        return {
          ...parsed,
          archiveFormat: 'mvr_zip',
          embeddedGdtfCount: gdtfEntries.length,
          warnings,
        };
      }

      // Single GDTF fixture archive import (description.xml at archive root)
      const descEntry = entryNames.find((n) => n.toLowerCase().endsWith('description.xml'));
      if (descEntry) {
        const xmlText = await zip.files[descEntry].async('string');
        const shortMatch = xmlText.match(/ShortName="([^"]+)"/i);
        const nameMatch = xmlText.match(/FixtureType[^>]*Name="([^"]+)"/i);
        const channelMatches = xmlText.match(/<DMXChannel\b/gi);
        const token = shortMatch?.[1] ?? nameMatch?.[1] ?? fileName.replace(/\.gdtf$/i, '');
        const resolved = resolveGdtfBlockType(token);
        const cal = createDefaultCalibration(resolved);
        if (channelMatches && channelMatches.length > 0) {
          warnings.push(`Detected ${channelMatches.length} DMX channel(s) in GDTF profile.`);
        }
        return {
          blocks: [
            {
              id: `imp_gdtf_${Date.now().toString(36)}`,
              type: resolved,
              gx: 0,
              gy: 4,
              gz: -4,
              rotY: 0,
              calibration: cal,
            },
          ],
          importedCount: 1,
          skippedCount: 0,
          format: 'mvr_xml',
          archiveFormat: 'gdtf_zip',
          embeddedGdtfCount: 1,
          warnings,
        };
      }

      warnings.push('ZIP archive did not contain GeneralSceneDescription.xml or description.xml.');
      return {
        blocks: [],
        importedCount: 0,
        skippedCount: 0,
        format: 'mvr_xml',
        archiveFormat: 'mvr_zip',
        embeddedGdtfCount: gdtfEntries.length,
        warnings,
      };
    }
  }

  // Plain-text fallback: raw XML or CSV
  const text = new TextDecoder('utf-8').decode(rawBytes).trim();
  if (text.startsWith('<') || lower.endsWith('.xml')) {
    const parsed = parseMvrXmlToBlocks(text);
    return {
      ...parsed,
      archiveFormat: 'mvr_xml',
      embeddedGdtfCount: 0,
      warnings,
    };
  }

  const parsed = parseDmxPatchCsvToBlocks(text);
  return {
    ...parsed,
    archiveFormat: 'csv',
    embeddedGdtfCount: 0,
    warnings,
  };
}
