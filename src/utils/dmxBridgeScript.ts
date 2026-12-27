/**
 * Generates a standalone, zero-dependency Node.js UDP hardware bridge script
 * that receives WebSocket DMX frames from CDBPRO and broadcasts real
 * Art-Net 4 (UDP 6454) and ANSI E1.31 sACN (UDP 5568 multicast) packets
 * to physical lighting consoles, nodes, and stage fixtures.
 */
export function buildLocalHardwareBridgeScript(): string {
  return `#!/usr/bin/env node
/**
 * CDBPRO Local Hardware Bridge (Art-Net 4 + ANSI E1.31 sACN)
 * -----------------------------------------------------------
 * Zero-dependency Node.js 18+ script connecting CDBPRO in your browser
 * to real DMX512 / Art-Net 4 (UDP 6454) and sACN E1.31 (UDP 5568) gear.
 *
 * Usage:
 *   npm install ws
 *   node cdbpro-artnet-sacn-bridge.mjs
 *
 * Then inside CDBPRO -> MIDI / Protocols -> DMX Bridge URL:
 *   ws://localhost:8080
 */
import dgram from 'node:dgram';
import { WebSocketServer } from 'ws';

const WS_PORT = Number(process.env.CDBPRO_WS_PORT || 8080);
const ARTNET_PORT = 6454;
const SACN_PORT = 5568;
const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });

udp.bind(() => {
  udp.setBroadcast(true);
  console.log(\`[CDBPRO Bridge] UDP ready — Art-Net4 :\${ARTNET_PORT} | sACN E1.31 :\${SACN_PORT}\`);
});

function buildArtDmx(universe, channels, sequence = 1) {
  const len = 512;
  const pkt = Buffer.alloc(18 + len);
  pkt.write('Art-Net\\0', 0, 'ascii');
  pkt.writeUInt16LE(0x5000, 8); // OpDmx
  pkt.writeUInt16BE(14, 10); // ProtVer 14
  pkt.writeUInt8(sequence & 0xff, 12);
  pkt.writeUInt8(0, 13);
  pkt.writeUInt16LE(Math.max(0, universe - 1) & 0x7fff, 14);
  pkt.writeUInt16BE(len, 16);
  for (let i = 0; i < Math.min(len, channels.length); i++) {
    pkt[18 + i] = Math.max(0, Math.min(255, channels[i] | 0));
  }
  return pkt;
}

function sacnMulticastIp(universe) {
  const u = Math.max(1, Math.min(63999, universe | 0));
  return \`239.255.\${(u >> 8) & 0xff}.\${u & 0xff}\`;
}

function buildSacnPacket(universe, channels, sequence = 1, priority = 100) {
  const pkt = Buffer.alloc(638);
  pkt.writeUInt16BE(0x0010, 0); // Preamble Size
  pkt.writeUInt16BE(0x0000, 2); // Post-amble Size
  pkt.write('ASC-E1.17\\0\\0\\0', 4, 'ascii');
  pkt.writeUInt16BE(0x7000 | (638 - 16), 16); // Root Flags & Length
  pkt.writeUInt32BE(0x00000004, 18); // Root Vector (E1.31 Data)
  pkt.write('CDBPRO-BRIDGE-01', 22, 'ascii'); // CID (16 bytes)
  pkt.writeUInt16BE(0x7000 | (638 - 38), 38); // Framing Flags & Length
  pkt.writeUInt32BE(0x00000002, 40); // Framing Vector
  pkt.write('CDBPRO Show Controller', 44, 'ascii');
  pkt.writeUInt8(Math.max(0, Math.min(200, priority | 0)), 108);
  pkt.writeUInt8(sequence & 0xff, 111);
  pkt.writeUInt16BE(Math.max(1, Math.min(63999, universe | 0)), 113);
  pkt.writeUInt16BE(0x7000 | (638 - 115), 115); // DMP Flags & Length
  pkt.writeUInt8(0x02, 117); // DMP Vector
  pkt.writeUInt8(0xa1, 118); // Address Type & Data Type
  pkt.writeUInt16BE(0x0001, 121); // Address Increment
  pkt.writeUInt16BE(513, 123); // Property Value Count (start code + 512)
  pkt.writeUInt8(0x00, 125); // DMX Start Code
  for (let i = 0; i < Math.min(512, channels.length); i++) {
    pkt[126 + i] = Math.max(0, Math.min(255, channels[i] | 0));
  }
  return pkt;
}

const wss = new WebSocketServer({ host: '127.0.0.1', port: WS_PORT });
console.log(\`[CDBPRO Bridge] Listening on ws://127.0.0.1:\${WS_PORT}\`);

wss.on('connection', (ws) => {
  console.log('[CDBPRO Bridge] Browser connected');
  ws.on('message', (data, isBinary) => {
    try {
      if (isBinary) {
        udp.send(data, ARTNET_PORT, '255.255.255.255');
        return;
      }
      const msg = JSON.parse(data.toString());
      if (msg && msg.type === 'artnet_dmx' && Array.isArray(msg.channels)) {
        const universe = Number(msg.universe || 1);
        const seq = Number(msg.sequence || 1);
        const targetIp = typeof msg.targetIp === 'string' && msg.targetIp ? msg.targetIp : '255.255.255.255';
        const artBuf = buildArtDmx(universe, msg.channels, seq);
        udp.send(artBuf, Number(msg.port || ARTNET_PORT), targetIp);
        const sacnBuf = buildSacnPacket(universe, msg.channels, seq, Number(msg.priority || 100));
        udp.send(sacnBuf, SACN_PORT, sacnMulticastIp(universe));
      }
    } catch (err) {
      console.error('[CDBPRO Bridge] Frame error:', err.message);
    }
  });
});
`;
}
