// MIPI I3C Basic v1.2 protocol helpers: parity, v1.2 address rules, BCR/PID/LVR/MDB/GETCAPS
// decoders, HDR-DDR CRC-5 & HDR-BT CRC-16/32 engines, and bit-level waveform encoders.

export const BROADCAST = 0x7e;
export const HOT_JOIN = 0x02;

export const hex = (v, w = 2) => '0x' + Number(v).toString(16).toUpperCase().padStart(w, '0');
export const bin = (v, w) => Number(v).toString(2).padStart(w, '0');

export function popcount(v) {
  let c = 0;
  while (v) { c += v & 1; v >>>= 1; }
  return c;
}

// Odd parity: total 1s across data + parity bit is odd (~^v).
export const oddParity = (v) => (popcount(v) & 1) ^ 1;

// Detailed MIPI I3C Basic v1.2 §4.3.2.2.5 address classification.
export function addressInfoV12(a) {
  if (a < 0 || a > 0x7f) return { status: 'forbidden', tier: 'Invalid', reason: 'Out of 7-bit address range (0x00–0x7F).' };
  if (a === 0x00) return { status: 'forbidden', tier: 'Never', reason: 'Reserved by I2C/I3C (General Call / START byte 7\'h00).' };
  if (a === 0x01) return { status: 'conditional', tier: 'SETDASA p2p only', reason: 'Reserved for SETDASA minimal point-to-point bus mode only (never general ENTDAA; Basic v1.2 §4.3.2.2.5).' };
  if (a === HOT_JOIN) return { status: 'forbidden', tier: 'Never', reason: 'Hot-Join reserved request address (7\'h02).' };
  if (a === 0x03) return { status: 'conditional', tier: 'Avoid (I2C rsvd)', reason: 'Marked reserved by I2C; Linux I3C core and reference RTL reserve 0x00–0x07.' };
  if (a >= 0x04 && a <= 0x07) return { status: 'conditional', tier: 'No I2C HS only', reason: 'I2C High-Speed master codes (0000_1XX). Usable in v1.2 only if no I2C HS-mode device exists; reserved outright by Linux & reference RTL.' };
  if (a === BROADCAST) return { status: 'forbidden', tier: 'Never', reason: 'I3C Broadcast address (7\'h7E).' };
  if (popcount(a ^ BROADCAST) === 1) return { status: 'forbidden', tier: 'Never (TE0)', reason: 'Hamming distance 1 from 7\'h7E: a single-bit flip turns it into 7\'h7E. Seeing this with RnW=0 triggers Target Error TE0 (§4.3.8.1.1).' };
  if (a === 0x78 || a === 0x79 || a === 0x7b) return { status: 'conditional', tier: 'No I2C 10-bit', reason: 'I2C 10-bit extended address prefix (1111_0XX). Usable in I3C Basic v1.2 only when no 10-bit I2C device is on the bus.' };
  if (a === 0x7d) return { status: 'conditional', tier: 'No I2C DevID', reason: 'I2C Device ID address. Usable in I3C Basic v1.2 only when no I2C Device ID target is on the bus.' };
  const prioNote = a <= 0x3f
    ? 'Free dynamic/group address · High-priority tier (A6=0): recommended for IBI / CRR requesters (§4.3.2.2.2).'
    : 'Free dynamic/group address · Non-requester tier (A6=1): if no A6=1 target raises IBIs, controller can switch 7E header to push-pull after A6 samples 1 (§4.3.2.2.2).';
  return { status: 'free', tier: a <= 0x3f ? 'Free (A6=0 IBI tier)' : 'Free (A6=1 std tier)', reason: prioNote };
}

// Strict allocator rule matching Linux i3c_bus_init_addrslots() and rtl/i3c_pkg.sv addr_reserved().
export function reservedReason(a) {
  if (a < 0 || a > 0x7f) return 'out of 7-bit range';
  if (a === BROADCAST) return 'I3C broadcast address (7\'h7E)';
  if (popcount(a ^ BROADCAST) === 1) return 'Hamming-1 neighbor of 7\'h7E (triggers TE0 if sent with W)';
  if (a === HOT_JOIN) return 'Hot-Join request address (7\'h02)';
  if (a <= 0x07) return 'reserved low range 0x00–0x07 (General Call, SETDASA p2p, HJ, I2C HS codes)';
  return null;
}

// ---------- Characteristic & Capability Registers (Basic v1.2 §4.3.1, §5) ----------
export function decodeBCR(b) {
  const role = (b >> 6) & 3;
  return [
    { bits: '7:6', name: 'Device Role', val: bin(role, 2),
      text: ['I3C Target', 'I3C Controller-capable (Secondary Controller / Target)', 'Reserved', 'Reserved'][role] },
    { bits: '5', name: 'Advanced Capabilities', val: (b >> 5) & 1,
      text: (b >> 5) & 1 ? 'Supports optional capabilities — query GETCAPS (0x95) GETCAP1–4 (§5.1.1.1)' : 'Base SDR target without optional GETCAPS features' },
    { bits: '4', name: 'Virtual Target Support', val: (b >> 4) & 1,
      text: (b >> 4) & 1 ? 'Exposes Virtual Target(s) or downstream bridged bus — query GETCAPS DB 0x93 (VTCAPS)' : 'Single physical target function' },
    { bits: '3', name: 'Offline Capable', val: (b >> 3) & 1,
      text: (b >> 3) & 1 ? 'May go offline (retains dynamic address; may need wake/retry)' : 'Always responds to I3C commands while powered' },
    { bits: '2', name: 'IBI Payload', val: (b >> 2) & 1,
      text: (b >> 2) & 1 ? 'Accepted IBI is followed by Mandatory Data Byte (MDB) + optional payload (also enables 3rd byte in GETMRL/SETMRL)' : 'IBIs carry no data byte after ACK' },
    { bits: '1', name: 'IBI Request Capable', val: (b >> 1) & 1,
      text: (b >> 1) & 1 ? 'Can pull SDA low / arbitrate to raise In-Band Interrupts when ENEC.ENINT=1' : 'Never initiates IBIs' },
    { bits: '0', name: 'Max Data Speed Limitation', val: b & 1,
      text: b & 1 ? 'Speed or tSCO limited — controller MUST read GETMXDS (0x94); required if tSCO > 20 ns' : 'No speed limitation: full 12.5 MHz SDR & tSCO ≤ 20 ns' },
  ];
}

export function decodeLVR(lvr) {
  const idx = (lvr >> 5) & 7;
  const mode = (lvr >> 4) & 1;
  const fn = lvr & 0xf;
  const idxMap = {
    0: 'Index 0: Has true 50 ns spike filter → full-speed I3C SDR & HDR allowed on bus (keep SCL high within tDIG_H_MIXED 32–45 ns)',
    1: 'Index 1: No 50 ns spike filter, but tolerates max I3C fSCL frequency',
    2: 'Index 2: No 50 ns spike filter and does NOT tolerate max fSCL → forces entire bus to I2C Fm/Fm+ rates; HDR disallowed',
  };
  return [
    { bits: '7:5', name: 'Legacy I2C Category Index', val: bin(idx, 3), text: idxMap[idx] || 'Reserved category (011–111)' },
    { bits: '4', name: 'I2C Speed Mode', val: mode, text: mode ? 'Fm mode only (400 kHz max)' : 'Fm+ capable (1 MHz max)' },
    { bits: '3:0', name: 'MIPI Legacy Function ID', val: hex(fn, 1), text: fn === 0 ? 'Reserved (0x0)' : `Legacy device function code ${fn}` },
  ];
}

export function decodePID(pid) {
  const manuf = Number((pid >> 33n) & 0x7fffn);
  const rnd = Number((pid >> 32n) & 1n);
  const lower = Number(pid & 0xffffffffn);
  const out = [
    { bits: '47:33', name: 'MIPI Manufacturer ID', val: hex(manuf, 4), text: '15-bit vendor ID assigned by MIPI Alliance (0x0000/0x7FFF invalid)' },
    { bits: '32', name: 'PID Type Selector', val: rnd,
      text: rnd ? 'Lower 32 bits are random (ephemeral collision-avoidance ID)' : 'Lower 32 bits are fixed vendor structure (Part ID / Instance ID / Extra)' },
  ];
  if (rnd) {
    out.push({ bits: '31:0', name: 'Random Lower 32b', val: hex(lower, 8), text: 'Random value generated to prevent ENTDAA arbitration ties' });
  } else {
    out.push({ bits: '31:16', name: 'Part ID', val: hex(lower >>> 16, 4), text: 'Vendor-assigned device part number' });
    out.push({ bits: '15:12', name: 'Instance ID', val: (lower >>> 12) & 0xf, text: 'Distinguishes identical chips on the same bus (e.g. strap pins)' });
    out.push({ bits: '11:0', name: 'Vendor Extra / Rev', val: hex(lower & 0xfff, 3), text: 'Revision or additional vendor sub-ID' });
  }
  return out;
}

export function decodeMDB(mdb) {
  const grp = (mdb >> 5) & 7;
  const spec = mdb & 0x1f;
  const groups = [
    ['User / Vendor Defined', 'Vendor-specific interrupt meaning'],
    ['MIPI I3C Working Group', spec === 0x0d ? 'Error condition with extra payload bytes (0x2D)' : spec === 0x0e ? 'Generic error without extra bytes (0x2E)' : spec === 0x12 ? 'Monitoring-device interrupt enabling (0x32)' : spec === 0x17 ? 'D2D Tunneling event (0x37)' : 'Reserved I3C WG specific ID'],
    ['Other MIPI Working Groups', 'Camera WG / Debug WG assigned interrupt IDs'],
    ['Non-MIPI Standards Body', 'JEDEC / DMTF / external standard assignment'],
    ['Timing Information (Async Mode 0)', 'Followed immediately by 3 calibration bytes: T_C1_LSB, T_C1_MSB, T_C2 (Basic v1.2 §6.6)'],
    ['Pending Read Notification', spec === 0x0e ? 'MCTP packet awaiting read (0xAE) — triggers HCI Auto-Command or immediate private read' : spec === 0x0d ? 'MIPI Debug WG pending read (0xAD)' : spec >= 0x10 ? 'Vendor pending-read channel (0xB0–0xBF)' : 'Standard pending-read ID'],
    ['Reserved', 'Reserved by MIPI (3\'b110)'],
    ['Reserved', 'Reserved by MIPI (3\'b111)'],
  ];
  return [
    { bits: '7:5', name: 'Interrupt Group ID', val: bin(grp, 3), text: groups[grp][0] },
    { bits: '4:0', name: 'Specific Interrupt ID', val: hex(spec, 2), text: groups[grp][1] },
  ];
}

export function decodeGETCAPS(bytes) {
  const b1 = bytes[0] ?? 0, b2 = bytes[1] ?? 0, b3 = bytes[2] ?? 0, b4 = bytes[3] ?? 0;
  const rows = [
    { bits: 'CAP1[3:0]', name: 'HDR Modes Supported', val: hex(b1 & 0x0f, 1),
      text: [b1 & 1 ? 'HDR-DDR (Mode 0)' : '', b1 & 2 ? 'HDR-TSP' : '', b1 & 4 ? 'HDR-TSL' : '', b1 & 8 ? 'HDR-BT (Mode 3)' : ''].filter(Boolean).join(', ') || 'None (SDR only)' },
  ];
  if (bytes.length >= 2) {
    const ver = b2 & 0x0f;
    const grp = (b2 >> 4) & 3;
    rows.push(
      { bits: 'CAP2[7:6]', name: 'HDR-DDR Abort Capabilities', val: bin((b2 >> 6) & 3, 2),
        text: `CRC on early abort: ${(b2 >> 7) & 1 ? 'Yes' : 'No'} · Target write-abort request: ${(b2 >> 6) & 1 ? 'Yes' : 'No'}` },
      { bits: 'CAP2[5:4]', name: 'Group Address Capacity', val: grp, text: grp === 3 ? '3 or more group addresses' : `${grp} group address(es)` },
      { bits: 'CAP2[3:0]', name: 'I3C 1.x Minor Version', val: ver, text: ver === 2 ? 'v1.2' : ver === 1 ? 'v1.1 / v1.1.1' : ver === 0 ? '0 (illegal in v1.1.1+)' : `v1.${ver}` },
    );
  }
  if (bytes.length >= 3) {
    rows.push({
      bits: 'CAP3[7:0]', name: 'Extended Features', val: hex(b3, 2),
      text: [
        b3 & 0x80 ? 'Timing Control (≥1 mode)' : '',
        b3 & 0x40 ? 'Pending Read Notification IBIs' : '',
        b3 & 0x20 ? 'HDR-BT CRC-32' : '',
        b3 & 0x10 ? 'GETSTATUS Defining Byte' : '',
        b3 & 0x08 ? 'GETCAPS Defining Byte (note §5.4.1 bit 3/4 erratum)' : '',
        b3 & 0x01 ? 'Multi-Lane (MLANE)' : '',
      ].filter(Boolean).join(' · ') || 'No CAP3 flags set',
    });
  }
  if (bytes.length >= 4) {
    rows.push({
      bits: 'CAP4[3:0]', name: 'In-HDR CCC Support', val: hex(b4 & 0x0f, 1),
      text: [b4 & 1 ? 'CCCs inside HDR-DDR' : '', b4 & 8 ? 'CCCs inside HDR-BT' : ''].filter(Boolean).join(', ') || 'No CCCs inside HDR',
    });
  }
  return rows;
}

// ---------- HDR-DDR (F001) & HDR-BT (F003) Math (Basic v1.2 §6.2, §6.4) ----------
export function hdrDdrParity(w16) {
  let pa1 = 0, pa0 = 1;
  for (let i = 0; i < 16; i++) {
    const b = (w16 >> i) & 1;
    if (i & 1) pa1 ^= b;
    else pa0 ^= b;
  }
  return [pa1, pa0];
}

// Bit 0 parity-adjust is chosen as XOR of even bits [14,12,10,8,6,4,2] so PA0 == 1 always.
export function hdrDdrCmdWord(rw, cmd7, addr7) {
  const base = ((rw ? 1 : 0) << 15) | ((cmd7 & 0x7f) << 8) | ((addr7 & 0x7f) << 1);
  let adj = 0;
  for (let i = 2; i <= 14; i += 2) adj ^= (base >> i) & 1;
  return base | adj;
}

// Exact Basic v1.2 §6.2.3.6 CRC-5: poly x^5 + x^2 + 1, init 0x1F, MSB-first over 16-bit payloads.
export function hdrDdrCrc5(words16) {
  let c = 0x1f;
  for (const w of words16) {
    for (let i = 15; i >= 0; i--) {
      const b = (w >> i) & 1;
      const fb = b ^ ((c >> 4) & 1);
      const c3 = (c >> 3) & 1;
      const c2 = (c >> 2) & 1;
      const c1 = ((c >> 1) & 1) ^ fb;
      const c0 = c & 1;
      c = (c3 << 4) | (c2 << 3) | (c1 << 2) | (c0 << 1) | fb;
    }
  }
  return c & 0x1f;
}

// HDR-BT CRC-16 (poly 0x8005, reflected 0xA001, init 0xFFFF, no final XOR; [0xF7] -> 0xC6FE)
export function hdrBtCrc16(bytes) {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte & 0xff;
    for (let i = 0; i < 8; i++) crc = (crc & 1) ? ((crc >>> 1) ^ 0xa001) : (crc >>> 1);
  }
  return crc & 0xffff;
}

// HDR-BT CRC-32 (JAMCRC: poly 0x04C11DB7, reflected 0xEDB88320, init 0xFFFFFFFF, no final XOR)
export function hdrBtCrc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte & 0xff;
    for (let i = 0; i < 8; i++) crc = (crc & 1) ? ((crc >>> 1) ^ 0xedb88320) : (crc >>> 1);
  }
  return crc >>> 0;
}

// ---------- Waveform Frame Builder ----------
const bit = (v, drv, od, tag, label) => ({ k: 'bit', v: v ? 1 : 0, drv, od, tag, label });

export class Frame {
  constructor() { this.slots = []; this.groups = []; }
  _g(label, n, cls) { const end = this.slots.length; this.groups.push({ start: end - n, end, label, cls }); }
  S(by) { this.slots.push(by ? { k: 'S', by } : { k: 'S' }); return this; }
  Sr() { this.slots.push({ k: 'Sr' }); return this; }
  P() { this.slots.push({ k: 'P' }); return this; }
  hdrExit() { this.slots.push({ k: 'exit' }); this._g('HDR Exit (4↓)', 1, 'tbit'); return this; }
  hdrRestart() { this.slots.push({ k: 'restart' }); this._g('HDR Restart', 1, 'addr'); return this; }
  targetResetPat() { this.slots.push({ k: 'rstpat' }); this._g('Target Reset (14 edges)', 1, 'nack'); return this; }

  header(addr, rnw, { od = true, drv = 'C', note } = {}) {
    for (let i = 6; i >= 0; i--) this.slots.push(bit((addr >> i) & 1, drv, od, 'addr'));
    this._g(note || `Addr ${hex(addr)}`, 7, 'addr');
    this.slots.push(bit(rnw, drv, od, 'rnw'));
    this._g(rnw ? 'R' : 'W', 1, 'rnw');
    return this;
  }
  ack(ok = true, drv = 'T') {
    this.slots.push(ok ? bit(0, drv, true, 'ack') : bit(1, 'none', true, 'nack'));
    this._g(ok ? 'ACK' : 'NACK', 1, ok ? 'ack' : 'nack');
    return this;
  }
  wbyte(b, label, tag = 'data') {
    for (let i = 7; i >= 0; i--) this.slots.push(bit((b >> i) & 1, 'C', false, tag));
    this._g(label || `Data ${hex(b)}`, 8, tag);
    this.slots.push(bit(oddParity(b), 'C', false, 'tbit'));
    this._g('T', 1, 'tbit');
    return this;
  }
  rbyte(b, more, label) {
    for (let i = 7; i >= 0; i--) this.slots.push(bit((b >> i) & 1, 'T', false, 'rdata'));
    this._g(label || `Data ${hex(b)}`, 8, 'rdata');
    this.slots.push(bit(more ? 1 : 0, 'T', false, 'tbit'));
    this._g(more ? 'T=1 more' : 'T=0 end', 1, 'tbit');
    return this;
  }
  i2cbyte(b, drv = 'C', ackBy = 'T') {
    for (let i = 7; i >= 0; i--) this.slots.push(bit((b >> i) & 1, drv, true, 'data'));
    this._g(`Data ${hex(b)}`, 8, 'data');
    return this.ack(true, ackBy);
  }
  raw(bits, drv, od, tag, label) {
    for (const v of bits) this.slots.push(bit(v, drv, od, tag));
    this._g(label, bits.length, tag);
    return this;
  }
  // 20-bit HDR-DDR word across 10 SCL cycles (pre1/pre0 + 16b payload + pa1/pa0)
  ddrWord(pre1, pre0, w16, { drvPre1 = 'C', drvPre0 = 'C', odPre0 = false, drvPay = 'C', label } = {}) {
    const [pa1, pa0] = hdrDdrParity(w16);
    this.slots.push({ k: 'ddr', b1: pre1, b0: pre0, drv1: drvPre1, drv0: drvPre0, od1: false, od0: odPre0, tag: 'pre', note: `PRE=${pre1}${pre0}` });
    this._g(`PRE ${pre1}${pre0}`, 1, pre0 === 0 && odPre0 ? 'ack' : 'addr');
    for (let c = 0; c < 8; c++) {
      const b1 = (w16 >> (15 - 2 * c)) & 1;
      const b0 = (w16 >> (14 - 2 * c)) & 1;
      this.slots.push({ k: 'ddr', b1, b0, drv1: drvPay, drv0: drvPay, tag: 'ddrw' });
    }
    this._g(label || `DDR ${hex(w16, 4)}`, 8, 'data');
    this.slots.push({ k: 'ddr', b1: pa1, b0: pa0, drv1: drvPay, drv0: drvPay, tag: 'ddrp', note: `PA=${pa1}${pa0}` });
    this._g(`PA ${pa1}${pa0}`, 1, 'tbit');
    return this;
  }
  // 12-edge (6 SCL clock) HDR-DDR CRC-5 word: PRE 01 + Token 4'hC (1100) + CRC5[4:0] + Setup(1)
  ddrCrc(crc5, drv = 'C') {
    this.slots.push({ k: 'ddr', b1: 0, b0: 1, drv1: drv, drv0: drv, tag: 'pre', note: 'CRC Preamble 01' });
    this._g('PRE 01', 1, 'addr');
    const bits = [1, 1, 0, 0, (crc5 >> 4) & 1, (crc5 >> 3) & 1, (crc5 >> 2) & 1, (crc5 >> 1) & 1, crc5 & 1, 1];
    for (let c = 0; c < 5; c++) {
      this.slots.push({ k: 'ddr', b1: bits[2 * c], b0: bits[2 * c + 1], drv1: drv, drv0: drv, tag: 'crc' });
    }
    this._g(`0xC + CRC5 ${hex(crc5, 2)} + 1`, 5, 'ack');
    return this;
  }
}

// ---- Transaction Builders ----
export function privateWrite(addr, bytes, { broadcastFirst = true } = {}) {
  const f = new Frame().S();
  if (broadcastFirst) f.header(BROADCAST, 0, { note: 'Broadcast 7E' }).ack(true, 'T').Sr();
  f.header(addr, 0, { od: !broadcastFirst }).ack(true);
  bytes.forEach((b) => f.wbyte(b));
  return f.P();
}

export function privateRead(addr, bytes, { broadcastFirst = true } = {}) {
  const f = new Frame().S();
  if (broadcastFirst) f.header(BROADCAST, 0, { note: 'Broadcast 7E' }).ack(true, 'T').Sr();
  f.header(addr, 1, { od: !broadcastFirst }).ack(true);
  bytes.forEach((b, i) => f.rbyte(b, i < bytes.length - 1));
  return f.P();
}

export function cccBroadcast(code, data = [], { defByte } = {}) {
  const f = new Frame().S().header(BROADCAST, 0, { note: 'Broadcast 7E' }).ack(true);
  f.wbyte(code, `CCC ${hex(code)}`);
  if (defByte !== undefined && defByte !== null) f.wbyte(defByte, `DB ${hex(defByte)}`, 'defb');
  data.forEach((b) => f.wbyte(b));
  return f.P();
}

export function cccDirect(code, addr, rnw, data = [], { defByte } = {}) {
  const f = new Frame().S().header(BROADCAST, 0, { note: 'Broadcast 7E' }).ack(true);
  f.wbyte(code, `CCC ${hex(code)}`);
  if (defByte !== undefined && defByte !== null) f.wbyte(defByte, `DB ${hex(defByte)}`, 'defb');
  f.Sr().header(addr, rnw, { od: false }).ack(true);
  if (rnw) data.forEach((b, i) => f.rbyte(b, i < data.length - 1));
  else data.forEach((b) => f.wbyte(b));
  return f.P();
}

export function i2cWrite(addr, bytes) {
  const f = new Frame().S().header(addr, 0, { note: `I2C addr ${hex(addr)}` }).ack(true);
  bytes.forEach((b) => f.i2cbyte(b));
  return f.P();
}

// Same-frame RSTACT + 14-transition Target Reset Pattern (Basic v1.2 §4.3.9.3)
export function targetResetFrame({ rstactDb = 0x01, directAddr = null } = {}) {
  const f = new Frame().S().header(BROADCAST, 0, { note: 'Broadcast 7E' }).ack(true);
  if (directAddr !== null) {
    f.wbyte(0x9a, 'RSTACT (0x9A)').wbyte(rstactDb, `DB ${hex(rstactDb)}`, 'defb');
    f.Sr().header(directAddr, 0, { od: false }).ack(true);
  } else if (rstactDb !== null) {
    f.wbyte(0x2a, 'RSTACT (0x2A)').wbyte(rstactDb, `DB ${hex(rstactDb)}`, 'defb');
  }
  return f.targetResetPat().Sr().P();
}

// Controller Error CE2 recovery: 7E/W NACKed -> HDR Exit Pattern (4 falls) + STOP (§4.3.8.2.3)
export function ce2RecoveryFrame() {
  return new Frame().S().header(BROADCAST, 0, { note: 'Broadcast 7E' }).ack(false).hdrExit().P();
}

// Complete HDR-DDR transaction waveform (ENTHDR0 -> CMD -> DATA... -> CRC-5 -> Exit/Restart)
export function hdrDdrTransfer({ rw = 0, cmd = 0x05, addr = 0x52, words = [0xa55a], nack = false, endMode = 'exit' } = {}) {
  const f = new Frame().S().header(BROADCAST, 0, { note: 'Broadcast 7E' }).ack(true);
  f.wbyte(0x20, 'ENTHDR0 (0x20)');
  const cmdW = hdrDdrCmdWord(rw, cmd, addr);
  f.ddrWord(0, 1, cmdW, { label: `CMD ${hex(cmdW, 4)} (${rw ? 'R' : 'W'})` });
  if (nack) {
    f.slots.push({ k: 'ddr', b1: 1, b0: 1, drv1: rw ? 'T' : 'C', drv0: 'none', od0: true, tag: 'pre', note: 'Target NACK (PRE=11)' });
    f._g('NACK (11)', 1, 'nack');
  } else {
    const payDrv = rw ? 'T' : 'C';
    words.forEach((w, idx) => {
      const first = idx === 0;
      f.ddrWord(1, first ? 0 : 1, w & 0xffff, {
        drvPre1: payDrv,
        drvPre0: first ? 'T' : (rw ? 'C' : 'T'),
        odPre0: true,
        drvPay: payDrv,
        label: `DATA ${hex(w & 0xffff, 4)}`,
      });
    });
    const crc = hdrDdrCrc5([cmdW, ...words.map((w) => w & 0xffff)]);
    f.ddrCrc(crc, payDrv);
  }
  if (endMode === 'restart') f.hdrRestart();
  else f.hdrExit().P();
  return f;
}

// ENTDAA with a set of devices. Note: per Basic v1.2 §4.3.4.2 step 9 and rtl/i3c_ctrl.sv,
// the 7-bit assigned dynamic address + PAR bit are clocked in open-drain timing!
export function entdaa(devices, firstAddr = 0x08) {
  const f = new Frame().S().header(BROADCAST, 0, { note: 'Broadcast 7E' }).ack(true);
  f.wbyte(0x07, 'CCC ENTDAA 0x07');
  const log = [];
  let pending = devices.map((d) => ({ ...d, id: (d.pid << 16n) | (BigInt(d.bcr) << 8n) | BigInt(d.dcr) }));
  let next = firstAddr;
  const assigned = [];
  while (true) {
    f.Sr().header(BROADCAST, 1, { od: true, note: 'Broadcast 7E' });
    if (!pending.length) {
      f.ack(false);
      log.push('No device ACKs 7E/R → DAA is complete; controller issues STOP.');
      break;
    }
    f.ack(true);
    let alive = pending.slice();
    const bits = [];
    const losses = [];
    for (let i = 63; i >= 0; i--) {
      const vals = alive.map((d) => Number((d.id >> BigInt(i)) & 1n));
      const wire = Math.min(...vals);
      bits.push(wire);
      const lost = alive.filter((d, j) => vals[j] !== wire);
      if (lost.length) losses.push(`bit ${i}: ${lost.map((d) => d.name).join(', ')} drove 1 (released) while bus was 0 → backs off`);
      alive = alive.filter((d, j) => vals[j] === wire);
    }
    const win = alive[0];
    f.raw(bits.slice(0, 48), 'T', true, 'pid', `PID (48b) ${win.name}`);
    f.raw(bits.slice(48, 56), 'T', true, 'bcr', `BCR ${hex(win.bcr)}`);
    f.raw(bits.slice(56, 64), 'T', true, 'dcr', `DCR ${hex(win.dcr)}`);
    while (reservedReason(next)) next++;
    const a = next++;
    const addrBits = [];
    for (let i = 6; i >= 0; i--) addrBits.push((a >> i) & 1);
    f.raw(addrBits, 'C', true, 'daddr', `Dyn addr ${hex(a)}`);
    f.raw([oddParity(a)], 'C', true, 'par', 'PAR');
    f.ack(true);
    log.push(`Round ${assigned.length + 1}: ${losses.length ? losses.join('; ') : 'uncontested'}. Winner ${win.name} (PID 0x${win.pid.toString(16).toUpperCase().padStart(12, '0')}) assigned ${hex(a)} (PAR=${oddParity(a)}).`);
    assigned.push({ name: win.name, addr: a });
    pending = pending.filter((d) => d !== win);
  }
  f.P();
  return { frame: f, log, assigned };
}

export function ibi(requesters, { ackIt = true, mdb = null, extra = [] } = {}) {
  const f = new Frame().S('T');
  let alive = requesters.slice();
  const bits = [];
  const log = [];
  for (let i = 6; i >= 0; i--) {
    const vals = alive.map((r) => (r.addr >> i) & 1);
    const wire = Math.min(...vals);
    bits.push(wire);
    const lost = alive.filter((r, j) => vals[j] !== wire);
    if (lost.length) log.push(`addr bit ${i} (A${i}): ${lost.map((r) => `${r.name} (${hex(r.addr)})`).join(', ')} lost arbitration → must wait for next Bus Available`);
    alive = alive.filter((r, j) => vals[j] === wire);
  }
  const win = alive[0];
  f.raw(bits, 'T', true, 'addr', `IBI from ${hex(win.addr)}`);
  f.raw([1], 'T', true, 'rnw', 'R');
  f.ack(ackIt, 'C');
  if (ackIt && mdb !== null) {
    const all = [mdb, ...extra];
    all.forEach((b, idx) => f.rbyte(b, idx < all.length - 1, idx === 0 ? `MDB ${hex(b)}` : `IBI[${idx}] ${hex(b)}`));
  }
  f.P();
  log.push(`Winner: ${win.name} at ${hex(win.addr)} (lowest dynamic address wins open-drain arbitration).`);
  log.push(ackIt
    ? (mdb !== null ? `Controller ACKs; target drives MDB ${hex(mdb)}${extra.length ? ` + ${extra.length} extra byte(s)` : ''}, terminated with T=0.` : 'Controller ACKs; no payload byte (BCR[2]=0).')
    : 'Controller NACKs: target keeps request pending (unless followed by DISEC DISINT).');
  return { frame: f, log };
}

export function hotJoin(ackIt) {
  return new Frame().S('T').header(HOT_JOIN, 0, { drv: 'T', note: 'Hot-Join 7\'h02' }).ack(ackIt, 'C').P();
}

export function controllerRequest(addr, ackIt) {
  return new Frame().S('T').header(addr, 0, { drv: 'T', note: `CRR from ${hex(addr)}` }).ack(ackIt, 'C').P();
}
