export interface ArtNetConfig {
  targetIp: string;
  port: number; // default 6454
  net: number; // 0..127
  subNet: number; // 0..15
  universe: number; // 0..15
}

export interface SacnConfig {
  universe: number; // 1..63999
  priority: number; // 0..200 (default 100)
  sourceName: string;
}

export type MtcFrameRate = 24 | 25 | 30;

export const DEFAULT_ARTNET_CONFIG: ArtNetConfig = {
  targetIp: '255.255.255.255',
  port: 6454,
  net: 0,
  subNet: 0,
  universe: 0,
};

export const DEFAULT_SACN_CONFIG: SacnConfig = {
  universe: 1,
  priority: 100,
  sourceName: 'CDBPRO Show Controller',
};

/**
 * Computes the Art-Net 4 15-bit Port-Address from Net (0..127), Sub-Net (0..15), and Universe (0..15).
 */
export function computeArtNetPortAddress(net: number, subNet: number, universe: number): number {
  const n = Math.max(0, Math.min(127, Math.floor(net)));
  const s = Math.max(0, Math.min(15, Math.floor(subNet)));
  const u = Math.max(0, Math.min(15, Math.floor(universe)));
  return (n << 8) | (s << 4) | u;
}

/**
 * Builds a spec-compliant Art-Net 4 ArtDmx packet (18-byte header + DMX512 payload).
 */
export function buildArtDmxPacket(
  config: ArtNetConfig,
  dmxSlots: Uint8Array,
  sequence = 1
): Uint8Array {
  const len = Math.max(2, Math.min(512, dmxSlots.length % 2 === 0 ? dmxSlots.length : dmxSlots.length + 1));
  const pkt = new Uint8Array(18 + len);
  // "Art-Net\0"
  pkt.set([0x41, 0x72, 0x74, 0x2d, 0x4e, 0x65, 0x74, 0x00], 0);
  // OpCode OpDmx (0x5000 little-endian)
  pkt[8] = 0x00;
  pkt[9] = 0x50;
  // Protocol Version 14 (big-endian)
  pkt[10] = 0x00;
  pkt[11] = 0x0e;
  // Sequence & Physical
  pkt[12] = sequence & 0xff;
  pkt[13] = 0x00;
  // SubUni & Net (little-endian Port-Address)
  const portAddr = computeArtNetPortAddress(config.net, config.subNet, config.universe);
  pkt[14] = portAddr & 0xff;
  pkt[15] = (portAddr >> 8) & 0x7f;
  // Length (big-endian)
  pkt[16] = (len >> 8) & 0xff;
  pkt[17] = len & 0xff;
  pkt.set(dmxSlots.subarray(0, Math.min(512, dmxSlots.length)), 18);
  return pkt;
}

export function formatPacketHexPreview(packet: Uint8Array, maxBytes = 18): string {
  return Array.from(packet.subarray(0, maxBytes))
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
}

/**
 * Calculates the ANSI E1.31 sACN multicast IPv4 address for universe 1..63999.
 */
export function getSacnMulticastIp(universe: number): string {
  const u = Math.max(1, Math.min(63999, Math.floor(universe)));
  const hi = (u >> 8) & 0xff;
  const lo = u & 0xff;
  return `239.255.${hi}.${lo}`;
}

/**
 * Builds a spec-compliant ANSI E1.31 sACN Data Packet (638 bytes: Root + Framing + DMP + DMX512).
 */
export function buildSacnPacket(
  config: SacnConfig,
  dmxSlots: Uint8Array,
  sequence = 1
): Uint8Array {
  const pkt = new Uint8Array(638);
  const view = new DataView(pkt.buffer);
  // Root Layer Preamble & Post-amble
  view.setUint16(0, 0x0010, false);
  view.setUint16(2, 0x0000, false);
  // ACN Packet Identifier: "ASC-E1.17\0\0\0"
  pkt.set([0x41, 0x53, 0x43, 0x2d, 0x45, 0x31, 0x2e, 0x31, 0x37, 0x00, 0x00, 0x00], 4);
  // Root Flags & Length (638 - 16 = 622)
  view.setUint16(16, 0x7000 | (638 - 16), false);
  // Root Vector: VECTOR_ROOT_E131_DATA (0x00000004)
  view.setUint32(18, 0x00000004, false);
  // Sender CID (16-byte ASCII identifier)
  const cid = 'CDBPRO-SACN-0001';
  for (let i = 0; i < 16; i++) pkt[22 + i] = cid.charCodeAt(i);
  // Framing Flags & Length (638 - 38 = 600)
  view.setUint16(38, 0x7000 | (638 - 38), false);
  // Framing Vector: VECTOR_E131_DATA_PACKET (0x00000002)
  view.setUint32(40, 0x00000002, false);
  // Source Name (64-byte UTF-8 null-padded)
  const src = (config.sourceName || 'CDBPRO Show Controller').slice(0, 63);
  for (let i = 0; i < src.length; i++) pkt[44 + i] = src.charCodeAt(i);
  // Priority (0..200)
  pkt[108] = Math.max(0, Math.min(200, Math.round(config.priority)));
  // Sequence Number
  pkt[111] = sequence & 0xff;
  // Universe (1..63999 big-endian)
  view.setUint16(113, Math.max(1, Math.min(63999, Math.round(config.universe))), false);
  // DMP Flags & Length (638 - 115 = 523)
  view.setUint16(115, 0x7000 | (638 - 115), false);
  // DMP Vector (0x02) & Address/Data Type (0xA1)
  pkt[117] = 0x02;
  pkt[118] = 0xa1;
  // Address Increment (0x0001) & Property Value Count (513 = start code + 512 slots)
  view.setUint16(121, 0x0001, false);
  view.setUint16(123, 513, false);
  // DMX Start Code (0x00)
  pkt[125] = 0x00;
  pkt.set(dmxSlots.subarray(0, Math.min(512, dmxSlots.length)), 126);
  return pkt;
}

export function secToSmpteParts(
  timeSec: number,
  fps: MtcFrameRate = 30
): { hours: number; minutes: number; seconds: number; frames: number } {
  const safe = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
  const totalFrames = Math.floor(safe * fps);
  const frames = totalFrames % fps;
  const totalSec = Math.floor(totalFrames / fps);
  const seconds = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const minutes = totalMin % 60;
  const hours = Math.floor(totalMin / 60) % 24;
  return { hours, minutes, seconds, frames };
}

/**
 * Encodes 8 MIDI Timecode (MTC) Quarter-Frame bytes (0xF1 <data>) for a given timecode & frame rate.
 */
export function encodeMtcQuarterFrames(timeSec: number, fps: MtcFrameRate = 30): number[][] {
  const { hours, minutes, seconds, frames } = secToSmpteParts(timeSec, fps);
  const rateBits = fps === 24 ? 0 : fps === 25 ? 1 : 3; // 30fps non-drop
  const nibbles = [
    frames & 0x0f,
    (frames >> 4) & 0x01,
    seconds & 0x0f,
    (seconds >> 4) & 0x03,
    minutes & 0x0f,
    (minutes >> 4) & 0x03,
    hours & 0x0f,
    ((rateBits & 0x03) << 1) | ((hours >> 4) & 0x01),
  ];
  return nibbles.map((nib, idx) => [0xf1, (idx << 4) | nib]);
}

export function buildNetworkPatchProfileJson(options: {
  projectName: string;
  artNet: ArtNetConfig;
  sacn: SacnConfig;
  mtcFps: MtcFrameRate;
  universeCount: number;
}): string {
  return JSON.stringify(
    {
      schema: 'cdbpro-show-control-v1',
      projectName: options.projectName,
      artNet: {
        ...options.artNet,
        portAddress: computeArtNetPortAddress(
          options.artNet.net,
          options.artNet.subNet,
          options.artNet.universe
        ),
        universesAllocated: options.universeCount,
      },
      sacn: {
        ...options.sacn,
        port: 5568,
        multicastIp: getSacnMulticastIp(options.sacn.universe),
        universesAllocated: options.universeCount,
      },
      mtc: {
        fps: options.mtcFps,
        format: `${options.mtcFps}fps`,
      },
    },
    null,
    2
  );
}
