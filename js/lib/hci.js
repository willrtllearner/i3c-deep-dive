// MIPI I3C HCI v1.2 data structures, descriptors, registers, and Extended Capabilities.
// Follows MIPI I3C HCI v1.2 (§6–§9) and TCRI command descriptor layouts (matching Linux
// drivers/i3c/master/mipi-i3c-hci/cmd_v1.c). Bit positions are 0..63 across DWORD0/DWORD1.

export const MODES_I3C = [
  'SDR0 (12.5 MHz typ.)', 'SDR1 (8 MHz)', 'SDR2 (6 MHz)', 'SDR3 (4 MHz)', 'SDR4 (2 MHz)',
  'HDR-TSx (TSP/TSL)', 'HDR-DDR (Mode 0)', 'HDR-BT (Mode 3)',
];
export const MODES_I2C = ['I2C Fm (400 kHz)', 'I2C Fm+ (1 MHz)', 'I2C user-defined 1', 'I2C user-defined 2', 'I2C user-defined 3'];

export const DTT_MODES = [
  '0: 0 data bytes (no Defining Byte)',
  '1: 1 data byte (BYTE_1)',
  '2: 2 data bytes (BYTE_1..2)',
  '3: 3 data bytes (BYTE_1..3)',
  '4: 4 data bytes (BYTE_1..4)',
  '5: Defining Byte (BYTE_1) + 0 data bytes (CP=1)',
  '6: Defining Byte (BYTE_1) + 1 data byte (BYTE_2, CP=1)',
  '7: Defining Byte (BYTE_1) + 2 data bytes (BYTE_2..3, CP=1)',
];

const F = (name, hi, lo, desc, opts = {}) => ({ name, hi, lo, desc, ...opts });

const TOC = F('TOC', 31, 31, 'Terminate On Completion. 1 → end transaction with STOP (or HDR Exit + STOP). 0 → hold bus open and chain next command via Repeated START (or HDR Restart).');
const ROC = F('WROC', 30, 30, 'Wait for / Write Response On Completion. 1 → always post a Response Descriptor (mandatory = 1 in DMA mode!). 0 → post response only on error (allowed only in PIO mode on write-type transfers).');
const TID = F('TID', 6, 3, 'Transaction ID (4 bits). Software tag echoed in Response Descriptor [27:24].');
const ATTR = (v) => F('CMD_ATTR', 2, 0, 'Command Attribute: 0 Regular, 1 Immediate, 2 Address Assignment, 3 Combo, 7 Internal Control.', { fixed: v });
const CMD = F('CMD', 14, 7, 'When CP=1: 8-bit CCC code (or 7-bit HDR command code). For Address Assignment: ENTDAA (0x07) or SETDASA (0x87) only.');
const CP = F('CP', 15, 15, 'Command Present. 1 → CMD holds a CCC (in SDR) or HDR command code. 0 → plain SDR private read/write.');
const DEV = F('DEV_INDEX', 20, 16, '5-bit index into the Device Address Table (DAT). Unused (set 0) on Broadcast CCCs (CMD[7]=0).');
const RNW = F('RNW', 29, 29, 'Direction: 1 = Read from target, 0 = Write to target (must be 0 for Immediate transfers).');
const MODE = F('MODE', 28, 26, 'Speed / transfer mode. I3C (DAT.DEVICE=0): 0..4 SDR0..4, 5 HDR-TSx (TSP if I2C_DEV_PRESENT=0 else TSL), 6 HDR-DDR, 7 HDR-BT. I2C (DAT.DEVICE=1): 0 Fm, 1 Fm+.', { enumI3C: MODES_I3C });

// HCI v1.2 §8.4.2 Internal Control sub-commands (CMD_ATTR = 7)
export const INTERNAL_CMDS = {
  0x0: { name: '0x0: NoOp', desc: 'Fence / no-op placeholder (e.g. overwriting cancelled DMA ring entries in place). No bus activity.', subFields: [] },
  0x1: { name: '0x1: Ring Bundle Lock / Unlock', desc: 'Locks or unlocks the DMA ring arbiter exclusively to this Ring Bundle across transfers (HCI §8.4.2.1).',
    subFields: [F('ON_OFF', 12, 12, '1 = Lock arbiter to this DMA bundle; 0 = Unlock.')] },
  0x2: { name: '0x2: Broadcast Address (7E) Enable / Disable', desc: 'Inline per-queue/ring override of HC_CONTROL.IBA_INCLUDE (HCI §8.4.2.2; supported in rtl/i3c_hci).',
    subFields: [F('ON_OFF', 12, 12, '1 = Prefix SDR private START transfers with 7E/W + Sr; 0 = direct START + DA.')] },
  0x3: { name: '0x3: Device Context Update', desc: 'Flushes/reloads the controller\'s cached DAT entry when DAT lives in host memory (TABLE_OFFSET=0, HCI §8.4.2.3).',
    subFields: [
      F('OP_TYPE', 13, 12, '0 = Entry added, 1 = Entry removed, 2 = Entry modified.'),
      F('INDEX', 18, 14, 'DAT entry index (0..31) to refresh from host memory.'),
    ] },
  0x4: { name: '0x4: Target Reset Pattern (Mandatory)', desc: 'Emits the 14-transition Target Reset Pattern or brackets an atomic same-frame RSTACT critical section (HCI §8.4.2.4, §6.15.1).',
    subFields: [
      F('RESET_OP_TYPE', 13, 12, '0 = Drive Target Reset Pattern immediately; 2 = Enter atomic RSTACT critical section; 3 = Leave critical section & emit pattern + Sr + P.'),
    ] },
  0x5: { name: '0x5: Controller SDA Recovery / Bus Reset (Mandatory)', desc: 'Runs stuck-SDA recovery clocks, Force STOP, CE2 4-fall HDR Exit Pattern, or full post-crash bus reset (HCI §8.4.2.5, §6.15.2).',
    subFields: [
      F('REC_RESET_PROC', 15, 12, '0 = I2C stuck-SDA (≤9 clocks), 1 = I3C SDR stuck-SDA, 2 = HDR-DDR stuck-SDA, 4 = Force STOP, 5 = CE2 HDR Exit Pattern, 7 = Full Bus Reset.'),
      F('SCL_SPEED', 19, 16, '0..4 = SDR0..4 (or I2C rates), 6 = HDR-DDR.'),
    ] },
  0x6: { name: '0x6: End Transfer & HDR Config', desc: 'Configures host-side early termination matching ENDXFER until the next STOP (HCI §8.4.2.6).',
    subFields: [
      F('END_XFER_TYPE', 15, 12, '1 = HDR-DDR (0xF7/0xAA), 2 = HDR-Ternary, 3 = Monitoring Device (0xFC).'),
      F('END_XFER_CONFIG', 23, 16, '8-bit ENDXFER parameter byte.'),
    ] },
  0x7: { name: '0x7: Controller Role Handoff (GETACCCR, v1.2)', desc: 'Issues direct GETACCCR (0x91) + STOP, switches to Standby Controller mode, and starts the 100 µs CE3 watchdog (HCI §8.4.2.7, §6.17.2).',
    subFields: [
      F('STBY_CR_DYN_ADDR', 18, 12, '7-bit dynamic address of recipient Secondary Controller.'),
      F('HANDOFF_RETRY', 20, 19, '0 = No retry; 1 = Retry once on error other than NACK.'),
    ] },
  0xd: { name: '0xD: Attempt Dead Bus Recovery (v1.2)', desc: 'Tests bus liveness over 50 ms (ENTAS3 tCAS max) and claims Active Controller role or joins as Standby Controller (HCI §8.4.2.8, §6.18).',
    subFields: [
      F('DBR_PROC', 14, 12, '0 = Test only (never claim), 1 = Simple DBR (pull SDA low), 2 = Use ExtCap 0x0B DBR_ENGAGE config.'),
      F('TRY_STANDBY', 15, 15, '1 = Join as Standby Controller if an Active Controller responds (returns 0xC SECONDARY_ROLE).'),
    ] },
};

export const DESCRIPTORS = {
  regular: {
    attr: 0, title: 'Regular Data Transfer',
    use: 'Arbitrary-length reads or writes via PIO XFER_DATA_PORT or DMA data buffers. Supports Defining Byte CCCs (DBP=1) and configurable Short Read Error checking (SRE).',
    fields: [ATTR(0), TID, CMD, CP, DEV,
      F('SRE', 24, 24, 'Short Read Error (TCRI / HCI v1.2). 1 → if target ends an I3C read early with T=0 before DATA_LENGTH, report ERR_STATUS = 0x7 (I3C_SHORT_READ_ERR) and halt. 0 → permitted short read returns 0x0 SUCCESS with actual byte count.'),
      F('DBP', 25, 25, 'Defining Byte Present. 1 → DEF_BYTE [39:32] is transmitted right after the CCC code (before Sr on Direct CCCs).'),
      MODE, RNW, ROC, TOC,
      F('DEF_BYTE', 39, 32, 'CCC Defining Byte transmitted when DBP=1 (e.g. GETCAPS DB 0x5A, RSTACT DB 0x01, GETSTATUS DB 0x91).'),
      F('DATA_LENGTH', 63, 48, 'Bytes to write, or maximum bytes to read (0..65535).')],
  },
  immediate: {
    attr: 1, title: 'Immediate Data Transfer',
    use: 'Inline write of 0–4 bytes carried directly inside DWORD1 (no data FIFO/DMA buffer). DTT 5–7 send BYTE_1 as a CCC Defining Byte + 0–2 payload bytes!',
    fields: [ATTR(1), TID, CMD, CP, DEV,
      F('DTT', 25, 23, 'Data Transfer Type (TCRI §7.1.2.1): 0..4 = 0..4 payload bytes (no DB); 5 = BYTE_1 is Defining Byte + 0 data bytes; 6 = BYTE_1 is DB + BYTE_2 data; 7 = BYTE_1 is DB + BYTE_2..3 data (5..7 require CP=1 & CMD_CCC_DEFBYTE=1).', { enumDTT: DTT_MODES }),
      MODE, RNW, ROC, TOC,
      F('DATA_BYTE_1', 39, 32, 'Payload byte 0 (DTT=1..4) OR CCC Defining Byte (DTT=5..7).'),
      F('DATA_BYTE_2', 47, 40, 'Payload byte 1 (DTT=2..4) OR Payload byte 0 after Defining Byte (DTT=6..7).'),
      F('DATA_BYTE_3', 55, 48, 'Payload byte 2 (DTT=3..4) OR Payload byte 1 after Defining Byte (DTT=7).'),
      F('DATA_BYTE_4', 63, 56, 'Payload byte 3 (DTT=4 only; 0 for DTT=5..7).')],
  },
  addr: {
    attr: 2, title: 'Address Assignment',
    use: 'Executes ENTDAA (0x07) or SETDASA (0x87) in hardware across DEV_COUNT consecutive DAT entries starting at DEV_INDEX, writing ENTDAA discoveries into the DCT. WROC and TOC must be 1 (HCI §8.4.1).',
    fields: [ATTR(2), TID, CMD, DEV,
      F('DEV_COUNT', 29, 26, 'Number of DAT slots to assign (1..15). For one-at-a-time ENTDAA (§8.4.1.1), set DEV_COUNT=1; response DATA_LENGTH=1 means more devices remain on the bus.'),
      ROC, TOC],
  },
  combo: {
    attr: 3, title: 'Combo Transfer (Sub-Offset Write + Read/Write)',
    use: 'Two-phase register transaction: Phase 1 writes an 8- or 16-bit register sub-offset; Phase 2 issues Repeated START and reads or writes DATA_LENGTH bytes.',
    fields: [ATTR(3), TID, CMD, CP, DEV,
      F('DATA_LENGTH_POSITION', 23, 22, 'Where data length is placed in HDR command phase (see TCRI Combo transfer table).'),
      F('FIRST_PHASE_MODE', 24, 24, 'Speed mode selector for Phase 1 sub-offset write.'),
      F('16_BIT_SUBOFFSET', 25, 25, '1 → send OFFSET [47:32] as 2 bytes; 0 → send OFFSET[7:0] (1 byte).'),
      MODE, RNW, ROC, TOC,
      F('OFFSET', 47, 32, '8- or 16-bit target register sub-offset written in Phase 1.'),
      F('DATA_LENGTH', 63, 48, 'Byte length of Phase 2 read/write payload.')],
  },
  internal: {
    attr: 7, title: 'Internal Control',
    use: 'Controller-directed operations & recovery sequences (HCI v1.2 §8.4.2): NoOp, Ring Lock, 7E Override, Device Context Update, Target Reset Pattern, Stuck-SDA/CE2 Recovery, Handoff (GETACCCR), and Dead Bus Recovery.',
    fields: [ATTR(7), TID,
      F('VENDOR_INFO_PRESENT', 7, 7, '1 → DWORD1 [63:32] carries vendor-specific payload; 0 → DWORD1 must be 0.'),
      F('MIPI_CMD', 11, 8, 'Sub-command opcode (0x0..0x7, 0xD). Check INT_CTRL_CMDS_EN [15:1] for supported mask (0x4 Target Reset & 0x5 SDA Recovery are mandatory!).'),
      F('SUBCMD_PARAMS', 31, 12, 'Sub-command parameters in bits [31:12] — dynamically decoded per MIPI_CMD in the builder.'),
      F('VENDOR_SPECIFIC', 63, 32, 'Vendor-defined payload when VENDOR_INFO_PRESENT=1.')],
  },
};

export function internalFieldsFor(mipiCmd) {
  const spec = INTERNAL_CMDS[mipiCmd];
  if (!spec) return DESCRIPTORS.internal.fields;
  return [
    ATTR(7), TID,
    DESCRIPTORS.internal.fields[2], // VENDOR_INFO_PRESENT
    DESCRIPTORS.internal.fields[3], // MIPI_CMD
    ...spec.subFields,
    DESCRIPTORS.internal.fields[5], // VENDOR_SPECIFIC
  ];
}

export const getField = (v, f) => Number((v >> BigInt(f.lo)) & ((1n << BigInt(f.hi - f.lo + 1)) - 1n));
export const setField = (v, f, x) => {
  const mask = ((1n << BigInt(f.hi - f.lo + 1)) - 1n) << BigInt(f.lo);
  return (v & ~mask) | ((BigInt(x) << BigInt(f.lo)) & mask);
};
export const width = (f) => f.hi - f.lo + 1;

export function attrOf(dw0) {
  const a = dw0 & 7;
  return Object.keys(DESCRIPTORS).find((k) => DESCRIPTORS[k].attr === a);
}

// ---------- Response Descriptor (HCI v1.2 §8.5) ----------
export const RESP_ERR = {
  0x0: ['SUCCESS', 'Command completed cleanly (permitted short reads return 0x0 with actual byte count).'],
  0x1: ['CRC', 'CRC mismatch in HDR-DDR (CRC-5) or HDR-BT (CRC-16/32).'],
  0x2: ['PARITY', 'SDR T-bit parity or HDR word parity error.'],
  0x3: ['FRAME', 'HDR framing / preamble / token error.'],
  0x4: ['ADDR_HEADER', 'Broadcast 7E/W NACKed (CE2) or unrecoverable header arbitration loss.'],
  0x5: ['NACK', 'Target NACKed its address (after DEV_NACK_RETRY_CNT retries) or ENTDAA/SETDASA address.'],
  0x6: ['OVL', 'PIO RX overflow / TX underflow (or MIPI_CMD 0x4 RSTACT critical-section underflow).'],
  0x7: ['I3C_SHORT_READ_ERR', 'Target ended read early (T=0) while Regular command had SRE=1 (bit 24).'],
  0x8: ['HC_ABORTED', 'Terminated by controller/host abort (HC_CONTROL.ABORT, PIO/Ring ABORT) or internal error.'],
  0x9: ['I2C_WR_DATA_NACK / BUS_ABORTED', 'I2C target NACKed a write byte, or I3C target aborted a write transfer.'],
  0xa: ['NOT_SUPPORTED', 'Unsupported descriptor attribute, DTT value, or Internal Control MIPI_CMD.'],
  0xb: ['RESERVED_0xB', 'Reserved in HCI v1.2.'],
  0xc: ['TYPE_SPECIFIC_0xC', 'Handoff (MIPI_CMD 0x7): GETACCCR_PARITY error · DBR (0xD): SECONDARY_ROLE joined · RSTACT (0x4): CMD_UNDERFLOW partial success.'],
  0xd: ['TYPE_SPECIFIC_0xD', 'Handoff (MIPI_CMD 0x7): GETACCCR_DYNADDR mismatch · DBR (0xD): REQUEST_SENT to live AC · RSTACT (0x4): SEQ_CANCELLED.'],
};
export const RESP_FIELDS = [
  F('ERR_STATUS', 31, 28, '4-bit completion status (0x0 = SUCCESS; non-zero halts PIO queue or stops faulting DMA ring).'),
  F('TID', 27, 24, 'Transaction ID copied from Command Descriptor [6:3].'),
  F('reserved', 23, 16, 'Reserved (0).'),
  F('DATA_LENGTH', 15, 0, 'Read: actual bytes received · Write: remaining unsent bytes · ENTDAA: 0 = done, 1 = more devices waiting · SETDASA error: failed slot = DEV_INDEX + DEV_COUNT − DATA_LENGTH.'),
];

// ---------- IBI Status Descriptor (HCI v1.2 §8.6) ----------
export const IBI_STATUS_TYPES = {
  0: 'REGULAR_IBI (000)',
  1: 'CREDIT_ACK (001)',
  2: 'SCHEDULED_CMD (010)',
  4: 'AUTOCMD_READ (100)',
  7: 'STBY_CR_BCAST_CCC (111)',
};
export const IBI_FIELDS = [
  F('IBI_STS', 31, 31, 'REGULAR_IBI/HJ/CRR: 0=ACKed, 1=NACKed · CREDIT_ACK: 0=Updated, 1=Dropped · AUTOCMD_READ: 0=Target ACKed read, 1=NACKed · Others: 0.'),
  F('ERROR', 30, 30, '1 = Truncated/aborted (IBI queue/ring full, zero credit with TERM_READ_ZERO_CREDIT=1, parity/CRC, 7E NACK) or Scheduled Command transfer error.'),
  F('STATUS_TYPE', 29, 27, 'HCI v1.2 3-bit event type: 000 REGULAR_IBI, 001 CREDIT_ACK, 010 SCHEDULED_CMD, 100 AUTOCMD_READ, 111 STBY_CR_BCAST_CCC.'),
  F('reserved', 26, 26, 'Reserved (0).'),
  F('TS', 25, 25, '1 = 16-byte controller timestamp header (64b C_REF + 64b C_C2) precedes MDB in the first segment/chunk (DAT.TS=1).'),
  F('LAST_STATUS', 24, 24, '1 = Final status descriptor for this event; 0 = More segments/chunks follow (note: CREDIT_ACK always sets LAST_STATUS=0!).'),
  F('CHUNKS', 23, 16, 'DMA mode only: number of contiguous IBI Data Ring chunks consumed by this descriptor (1..255; all full except last). 0 in PIO.'),
  F('TARGET_ADDR', 15, 9, 'IBI_ID[7:1]: target dynamic address (0x02 for Hot-Join; 0x7E for STBY_CR_BCAST_CCC; encoded HT1/HT2/HT3 instance & entry ID for SCHEDULED_CMD!).'),
  F('TARGET_RNW', 8, 8, 'IBI_ID[0]: 1 = IBI or AUTOCMD_READ; 0 = Hot-Join, CRR, CREDIT_ACK, or STBY_CR_BCAST_CCC.'),
  F('DATA_LENGTH', 7, 0, 'PIO: byte count in this segment · DMA: valid bytes in the LAST chunk only (total DMA bytes = (CHUNKS−1)×chunk_bytes + DATA_LENGTH).'),
];

// ---------- Device Address Table (DAT, 8B) & DCT (16B) (HCI v1.2 §8.1–§8.2) ----------
export const DAT_FIELDS = [
  F('STATIC_ADDRESS', 6, 0, '7-bit I2C address (when DEVICE=1) or static address used by SETDASA.'),
  F('IBI_PAYLOAD', 12, 12, '1 = Accepted IBI carries Mandatory Data Byte + optional payload (mirrors BCR[2]). Required for Auto-Command.'),
  F('IBI_REJECT', 13, 13, '1 = NACK IBIs from this target and auto-issue direct DISEC (DISINT). Ignored when IBI Credit Counting (ExtCap 0x0A) is enabled!'),
  F('CRR_REJECT', 14, 14, '1 = NACK Controller Role Requests and auto-issue direct DISEC (DISCR).'),
  F('TS', 15, 15, '1 = Prepend 16-byte controller timestamp (64b C_REF + 64b C_C2) before MDB on IBIs from this target (§6.9.3).'),
  F('DYNAMIC_ADDRESS', 22, 16, '7-bit dynamic address used for transfers and handed out during ENTDAA / SETDASA.'),
  F('DYNADDR_PARITY', 23, 23, 'Odd parity of DYNAMIC_ADDRESS (~^DA[6:0]), sent as PAR during ENTDAA.'),
  F('RING_ID', 28, 26, 'DMA mode: Ring Bundle index (0..7) receiving this target\'s IBIs (unknown targets default to Bundle 0).'),
  F('DEV_NACK_RETRY_CNT', 30, 29, '0..3 automatic controller retries when target NACKs its address.'),
  F('DEVICE', 31, 31, '0 = I3C target (uses DYNAMIC_ADDRESS); 1 = Legacy I2C target (uses STATIC_ADDRESS & I2C open-drain timing).'),
  F('AUTOCMD_MASK', 39, 32, 'Auto-Command bitmask applied to MDB: triggers auto-read when (MDB & MASK) == VALUE. Trap: MASK=0, VALUE=0 matches EVERY IBI!'),
  F('AUTOCMD_VALUE', 47, 40, 'Auto-Command expected masked MDB value (set VALUE=0xFF with MASK=0x00 to disable Auto-Command!).'),
  F('AUTOCMD_MODE', 50, 48, 'Auto-Command read mode: 0..4 SDR0..4, 5 HDR-TSx, 6 HDR-DDR.'),
  F('AUTOCMD_HDR_CODE', 58, 51, 'Auto-Command HDR read command code (values < 0x80 are forced to 0x80 in hardware).'),
];

export const DCT_LAYOUT = [
  ['DWORD0 [31:0]', 'PID[47:16]', 'Upper 32 bits of 48-bit Provisioned ID (Manufacturer ID + Type + upper Part/Random)'],
  ['DWORD1 [15:0]', 'PID[15:0]', 'Lower 16 bits of Provisioned ID (DWORD1[31:16] reserved 0)'],
  ['DWORD2 [7:0]', 'DCR', 'Device Characteristics Register (8-bit MIPI class code)'],
  ['DWORD2 [15:8]', 'BCR', 'Bus Characteristics Register (role, capabilities, IBI payload, GETMXDS flag)'],
  ['DWORD3 [7:0]', 'DYNAMIC_ADDRESS', '{odd_parity7(DA), DA[6:0]} assigned during ENTDAA (HCI v1.2 §8.2)'],
];

// ---------- DMA Transfer Descriptor (20B) & SG Memory Descriptor (12B) (HCI v1.2 §8.3, §8.7) ----------
export const DMA_XFER_LAYOUT = [
  ['DW0 (+0x00)', 'CMD_DESC_LO [31:0]', 'Command Descriptor DWORD0 (WROC bit 30 MUST be 1 in DMA mode!).'],
  ['DW1 (+0x04)', 'CMD_DESC_HI [31:0]', 'Command Descriptor DWORD1 (inline Immediate bytes, DEF_BYTE/DATA_LENGTH, or vendor info).'],
  ['DW2 (+0x08)', '[31] BLP · [30] IOC · [15:0] SIZE', 'BLP=0: contiguous buffer of SIZE bytes · BLP=1: Scatter-Gather list of SIZE Memory Descriptors · IOC=1: raise TRANSFER_COMPLETION_STAT.'],
  ['DW3 (+0x0C)', 'BUFFER_PTR_LO [31:0]', 'Low 32 bits of data buffer or SG list physical/IOVA address (DWORD-aligned: [1:0]==0).'],
  ['DW4 (+0x10)', 'BUFFER_PTR_HI [31:0]', 'High 32 bits of 64-bit buffer or SG list address (DW5+ untouched if XFER_STRUCT_SIZE > 20).'],
];

// ---------- Register Map: Base, PIO, DMA Ring Headers & Extended Capabilities (HCI v1.2 §7) ----------
export const REGS = [
  { off: 0x00, name: 'HCI_VERSION', desc: 'BCD version: 0x100 = v1.0, 0x110 = v1.1, 0x120 = v1.2, 0x200 = v2.0. Offset and layout are invariant across all HCI versions.' },
  { off: 0x04, name: 'HC_CONTROL', desc: 'Global host controller operational control.', fields: [
    [31, 'BUS_ENABLE', '1 = Enable bus operation. Clearing waits for active IBI and queued commands up to TOC=1; poll until reads 0.'],
    [30, 'RESUME', 'Reads 1 = SUSPENDED after transfer error, 0 = RUNNING. Write 1 (after flushing stale PIO FIFOs) to resume.'],
    [29, 'ABORT', '1 = Global abort at next byte boundary (propagates to PIO, all DMA rings, and clears Scheduled Commands R/S). Clear top-down!'],
    [12, 'HALT_ON_CMD_SEQ_TIMEOUT', '1 = Enter SUSPENDED state if an open TOC=0 sequence times out.'],
    [8, 'HOT_JOIN_CTRL', '0 = ACK Hot-Join requests; 1 = NACK Hot-Join and auto-broadcast DISEC (DISHJ).'],
    [7, 'I2C_DEV_PRESENT', '1 = Legacy I2C devices present (enforces mixed-bus timing and selects HDR-TSL instead of HDR-TSP).'],
    [6, 'MODE_SELECTOR', '0 = DMA Ring mode (blocks PIO section accesses!), 1 = PIO mode. Change only while BUS_ENABLE=0.'],
    [4, 'DATA_BYTE_ORDER_MODE', 'Read-only in v1.2: 0 = Little-Endian, 1 = Big-Endian. Applies ONLY to data payload streams, NEVER descriptors/registers!'],
    [3, 'AUTOCMD_DATA_RPT', 'v1.2: 0 = Coalesced (auto-read appended to REGULAR_IBI), 1 = Separated (distinct STATUS_TYPE=100 AUTOCMD_READ descriptor).'],
    [0, 'IBA_INCLUDE', '1 = Prefix every SDR private transfer after START with arbitrable 7E/W + Sr.']] },
  { off: 0x08, name: 'CONTROLLER_DEVICE_ADDR', desc: 'Controller\'s own dynamic address (renamed from MASTER_DEVICE_ADDR in v1.2).', fields: [
    [31, 'DYNAMIC_ADDR_VALID', '1 = DYNAMIC_ADDR is valid (must be 1 before initiating controller role handoff).'],
    ['22:16', 'DYNAMIC_ADDR', '7-bit self-assigned primary controller DA, or DA assigned by active controller while in Standby mode.']] },
  { off: 0x0c, name: 'HC_CAPABILITIES', desc: 'Read-only hardware feature capabilities.', fields: [
    [30, 'SG_CAPABILITY_DC_EN', 'Scatter-Gather supported for memory-resident Device Context (DAT/DCT).'],
    [29, 'SG_CAPABILITY_IBI_EN', 'Scatter-Gather supported for DMA IBI Status/Data rings.'],
    [28, 'SG_CAPABILITY_CR_EN', 'Scatter-Gather supported for DMA Command/Response rings & data buffers.'],
    ['21:20', 'CMD_SIZE', 'Command Descriptor size: 0 = 2 DWORDs (64-bit TCRI v1); others reserved in v1.2.'],
    [13, 'SCHEDULED_COMMANDS_EN', 'v1.2: Autonomous Scheduled Commands supported (see ExtCaps 0x0D/0x0E/0x0F).'],
    [12, 'IBI_CREDIT_COUNT_EN', 'v1.2: Per-target IBI Credit Counting supported (see ExtCap 0x0A).'],
    [11, 'IBI_DATA_ABORT_EN', 'v1.2: Live IBI payload abort supported (IBI_DATA_ABORT_CTRL @0x5C).'],
    [10, 'CMD_CCC_DEFBYTE', 'Defining-Byte CCC support in Regular (DBP) & Immediate (DTT 5–7) commands (mandatory = 1 since v1.1).'],
    [7, 'HDR_TS_EN', 'HDR-Ternary (TSP/TSL) supported.'],
    [6, 'HDR_DDR_EN', 'HDR-DDR (Mode 0) supported.'],
    [5, 'STANDBY_CR_CAP', 'v1.2: Standby Controller mode & role handoff supported (see ExtCap 0x12).'],
    [3, 'AUTO_COMMAND', 'Auto-Command pending-read offload on IBI MDB match supported.'],
    [2, 'COMBO_COMMAND', 'Combo (write sub-offset + Sr + read/write) descriptor supported.']] },
  { off: 0x10, name: 'RESET_CONTROL', desc: 'Self-clearing resets (bits 5:1 flush PIO queues only; ring headers are preserved across SOFT_RST).', fields: [
    [5, 'IBI_QUEUE_RST', 'Flush PIO IBI queue.'], [4, 'RX_FIFO_RST', 'Flush PIO RX data buffer.'], [3, 'TX_FIFO_RST', 'Flush PIO TX data buffer.'],
    [2, 'RESP_QUEUE_RST', 'Flush PIO Response queue.'], [1, 'CMD_QUEUE_RST', 'Flush PIO Command queue.'],
    [0, 'SOFT_RST', 'Whole-controller reset (poll until 0 before & after writing 1; stop DMA rings gracefully first!).']] },
  { off: 0x14, name: 'PRESENT_STATE', desc: 'Live bus ownership state.', fields: [[2, 'AC_CURRENT_OWN', '1 = Active Controller (owns SCL); 0 = Standby Controller (target role).']] },
  { off: 0x20, name: 'INTR_STATUS', desc: 'Top-level controller W1C interrupt status (+0x24 STATUS_ENABLE, +0x28 SIGNAL_ENABLE, +0x2C FORCE).', fields: [
    [14, 'SCHED_CMD_MISSED_TICK_STAT', 'v1.2: A Scheduled Commands tick arrived before the prior tick finished and was skipped.'],
    [13, 'HC_ERR_CMD_SEQ_TIMEOUT_STAT', 'Open TOC=0 command sequence exceeded timeout.'],
    [12, 'HC_WARN_CMD_SEQ_STALL_STAT', 'Open TOC=0 sequence stalled waiting for next command/data.'],
    [11, 'HC_SEQ_CANCEL_STAT', 'Controller cancelled an open TOC=0 sequence (emits HDR Exit + STOP).'],
    [10, 'HC_INTERNAL_ERR_STAT', 'Unrecoverable internal controller error.']] },
  { off: 0x30, name: 'DAT_SECTION_OFFSET', desc: 'Device Address Table pointer & geometry.', fields: [
    ['31:28', 'ENTRY_SIZE', '0 = 8-byte (2-DWORD) DAT entries.'],
    ['18:12', 'TABLE_SIZE', 'Number of DAT entries (1..32; note v1.0 reported DWORDs).'],
    ['11:0', 'TABLE_OFFSET', 'Byte offset from BASE; 0 = memory-resident Device Context via DEV_CTX_BASE_LO/HI.']] },
  { off: 0x34, name: 'DCT_SECTION_OFFSET', desc: 'Device Characteristics Table pointer & write index.', fields: [
    ['31:28', 'ENTRY_SIZE', '0 = 16-byte (4-DWORD) DCT entries.'],
    ['23:19', 'TABLE_INDEX', 'R/W next DCT slot filled by ENTDAA (auto-increments & wraps; driver writes 0 before ENTDAA).'],
    ['18:12', 'TABLE_SIZE', 'Number of DCT entries.'],
    ['11:0', 'TABLE_OFFSET', 'Byte offset from BASE; 0 = memory-resident.']] },
  { off: 0x38, name: 'RING_HEADERS_SECTION_OFFSET', desc: '[15:0] Byte offset of DMA Ring Headers section (0 = PIO-only controller).' },
  { off: 0x3c, name: 'PIO_SECTION_OFFSET', desc: '[15:0] Byte offset of PIO mailbox & threshold section (0 = DMA-only controller).' },
  { off: 0x40, name: 'EXT_CAPS_SECTION_OFFSET', desc: '[15:0] Byte offset of first EXTCAP_HEADER in the Extended Capabilities linked list (0 = none).' },
  { off: 0x4c, name: 'INT_CTRL_CMDS_EN', desc: 'Supported Internal Control (CMD_ATTR=7) sub-commands.', fields: [
    ['15:1', 'MIPI_CMDS_SUPPORTED', 'Bit n = MIPI_CMD n supported (bits 4 Target Reset & 5 SDA Recovery are mandatory 1!).'],
    [0, 'ICC_SUPPORT', 'Always 1 in HCI v1.2.']] },
  { off: 0x58, name: 'IBI_NOTIFY_CTRL', desc: 'Controls whether NACKed target requests generate rejected IBI Status Descriptors.', fields: [
    [3, 'NOTIFY_IBI_REJECTED', 'Post status with IBI_STS=1 on IBI rejected by IBI_REJECT or zero credit (once per 0-credit episode).'],
    [1, 'NOTIFY_CRR_REJECTED', 'Post status on rejected Controller Role Request.'],
    [0, 'NOTIFY_HJ_REJECTED', 'Post status on rejected Hot-Join request.']] },
  { off: 0x5c, name: 'IBI_DATA_ABORT_CTRL', desc: 'v1.2: Live truncation of runaway IBI or Auto-Command read payloads.', fields: [
    [31, 'IBI_DATA_ABORT_MON', '1 = Enable monitoring for abort writes.'],
    ['20:18', 'MATCH_STATUS_TYPE', '000 = REGULAR_IBI or 100 = AUTOCMD_READ.'],
    ['17:16', 'AFTER_N_CHUNKS', '0 = Abort at next byte boundary now; 1..3 = Abort after N additional chunks/segments.'],
    ['15:8', 'MATCH_IBI_ID', '{target_DA[6:0], 1\'b1} — bit 8 MUST be 1 or write is ignored (non-sticky).']] },
  { off: 0x60, name: 'DEV_CTX_BASE_LO / HI / SG', desc: '0x60/0x64: 64-bit host memory base when DAT_SECTION_OFFSET.TABLE_OFFSET=0. 0x68 DEV_CTX_SG: [31] BLP, [15:0] LIST_SIZE.' },
];

export const PIO_REGS = [
  { off: 0x00, name: 'COMMAND_QUEUE_PORT', desc: 'Write-only mailbox: push DWORD0 then DWORD1. Full 32-bit DWORD access (PSTRB=4\'b1111) mandatory!' },
  { off: 0x04, name: 'RESPONSE_QUEUE_PORT', desc: 'Read-only mailbox: pop one 32-bit Response Descriptor. Full 32-bit DWORD access mandatory!' },
  { off: 0x08, name: 'XFER_DATA_PORT', desc: 'Bidirectional 32-bit payload mailbox: push TX DWORDs / pop RX DWORDs (packed per DATA_BYTE_ORDER_MODE).' },
  { off: 0x0c, name: 'IBI_PORT', desc: 'Read-only 32-bit mailbox: pop IBI Status Descriptor, then ceil(DATA_LENGTH/4) payload DWORDs (repeat if LAST_STATUS=0).' },
  { off: 0x10, name: 'QUEUE_THLD_CTRL', desc: 'Queue thresholds & IBI slicing (0 is illegal for thresholds).', fields: [
    ['31:24', 'IBI_STATUS_THLD', 'Fire IBI_STATUS_THLD_STAT when queued IBI statuses ≥ N.'],
    ['23:16', 'IBI_DATA_SEGMENT_SIZE', 'Max DWORDs per PIO IBI status segment before splitting with LAST_STATUS=0.'],
    ['15:8', 'RESP_BUF_THLD', 'Fire RESP_READY_STAT when responses ≥ N.'],
    ['7:0', 'CMD_EMPTY_BUF_THLD', 'Fire CMD_QUEUE_READY_STAT when free command slots ≥ N.']] },
  { off: 0x14, name: 'DATA_BUFFER_THLD_CTRL', desc: 'Logarithmic data thresholds: each field value N encodes 2^(N+1) DWORDs.', fields: [
    ['26:24', 'RX_START_THLD', 'Free RX space required before starting a read (2^(N+1) DWORDs).'],
    ['18:16', 'TX_START_THLD', 'Queued TX data required before starting a write (or whole write queued).'],
    ['10:8', 'RX_BUF_THLD', 'Fire RX_THLD_STAT when RX DWORDs ≥ 2^(N+1).'],
    ['2:0', 'TX_BUF_THLD', 'Fire TX_THLD_STAT when free TX DWORDs ≥ 2^(N+1).']] },
  { off: 0x18, name: 'QUEUE_SIZE', desc: '[31:24] TX_DATA_BUFFER_SIZE, [23:16] RX_DATA_BUFFER_SIZE (2^(N+1) DWORDs), [15:8] IBI_STATUS_SIZE (DWORDs), [7:0] CR_QUEUE_SIZE (entries).' },
  { off: 0x1c, name: 'ALT_QUEUE_SIZE', desc: 'v1.2 extended sizing.', fields: [
    [28, 'EXT_IBI_QUEUE_EN', '1 = Total IBI queue depth is 8 × QUEUE_SIZE.IBI_STATUS_SIZE.'],
    [24, 'ALT_RESP_QUEUE_EN', '1 = Response queue has independent depth ALT_RESP_QUEUE_SIZE.'],
    ['7:0', 'ALT_RESP_QUEUE_SIZE', 'Independent Response queue entry count when bit 24 = 1.']] },
  { off: 0x20, name: 'PIO_INTR_STATUS', desc: 'PIO interrupt status (+0x24 STATUS_ENABLE, +0x28 SIGNAL_ENABLE, +0x2C FORCE). Bits 9 & 5 are W1C sticky; bits 4:0 are live level indicators!', fields: [
    [9, 'TRANSFER_ERR_STAT', 'Sticky W1C: a transfer failed (queue halted; inspect Response Descriptor).'],
    [5, 'TRANSFER_ABORT_STAT', 'Sticky W1C: active transfer aborted via PIO_CONTROL.ABORT or HC_CONTROL.ABORT.'],
    [4, 'RESP_READY_STAT', 'Level: queued responses ≥ RESP_BUF_THLD.'],
    [3, 'CMD_QUEUE_READY_STAT', 'Level: free command slots ≥ CMD_EMPTY_BUF_THLD.'],
    [2, 'IBI_STATUS_THLD_STAT', 'Level: complete IBI status entries ≥ IBI_STATUS_THLD.'],
    [1, 'RX_THLD_STAT', 'Level: available RX DWORDs ≥ RX_BUF_THLD.'],
    [0, 'TX_THLD_STAT', 'Level: free TX DWORDs ≥ TX_BUF_THLD.']] },
  { off: 0x30, name: 'PIO_CONTROL', desc: 'v1.2 dedicated PIO queue engine control.', fields: [
    [2, 'ABORT', '1 = Abort active PIO transfer and hold queue; write 0 to allow resumption.'],
    [1, 'RS', 'Run/Stop (reset 0): 1 = Execute queued PIO commands; 0 = Hold execution.'],
    [0, 'ENABLE', '1 = PIO ports & queues enabled (reset 1).']] },
];

export const RING_REGS = [
  { off: 0x00, name: 'RHS_CONTROL (Section Preamble)', desc: 'Ring Headers Section header (+0x04 + 4×n holds RHn_OFFSET relative to HCI BASE 0x0!).', fields: [
    ['31:24', 'PREAMBLE_SIZE', 'Preamble size in DWORDs (default 0x10 = 64 bytes).'],
    ['23:16', 'HEADER_SIZE', 'Per-bundle header size = 2^N DWORDs (default 5 → 32 DWORDs = 128 bytes).'],
    ['7:4', 'MAX_HEADER_COUNT_CAP', 'Hardware Ring Bundle count (1..8).'],
    ['3:0', 'MAX_HEADER_COUNT', 'Active Ring Bundles enabled by software (change only while all bundles disabled).']] },
  { off: 0x00, name: 'CR_SETUP (Bundle +0x00)', desc: 'Command / Response coupled ring geometry.', fields: [
    ['31:24', 'XFER_STRUCT_SIZE', 'Read-only Transfer Descriptor stride in bytes (≥ 20, multiple of 4).'],
    ['23:16', 'RESP_STRUCT_SIZE', 'Read-only Response Descriptor stride in bytes (≥ 4).'],
    ['7:0', 'RING_SIZE', 'Entries in BOTH Command & Response rings (0 = disabled, 1 = illegal, 2..255 valid; usable capacity = RING_SIZE − 1).']] },
  { off: 0x04, name: 'IBI_SETUP (Bundle +0x04)', desc: 'IBI Status Ring & chunked IBI Data Ring geometry.', fields: [
    ['31:24', 'IBI_STATUS_STRUCT_SIZE', 'Read-only IBI Status Descriptor stride (4 bytes).'],
    ['23:16', 'IBI_STATUS_RING_SIZE', 'Entries in IBI Status Ring (0 = disabled, 2..255 valid).'],
    ['12:10', 'CHUNK_SIZE', '0..6 → chunk_bytes = 2^(N+2) bytes (4, 8, 16, 32, 64, 128, or 256 bytes).'],
    ['9:0', 'CHUNK_COUNT', 'Total chunks in IBI Data Ring pool (0..1023; max pool ≈ 256 KB).']] },
  { off: 0x08, name: 'CHUNK_CONTROL (Bundle +0x08)', desc: '[31:0] CHUNK_COUNTER: monotonic (NO modulo!) free counter. Driver reads cached_cc, copies CHUNKS at (cached_cc % CHUNK_COUNT), advances IBI_DEQ_PTR, and writes cached_cc + CHUNKS.' },
  { off: 0x10, name: 'RH_INTR_STATUS (Bundle +0x10)', desc: 'Per-bundle W1C interrupt status (+0x14 STATUS_ENABLE, +0x18 SIGNAL_ENABLE, +0x1C FORCE).', fields: [
    [12, 'IBI_READY_STAT', 'New IBI Status Descriptor (and data chunks) written at IBI_ENQ_PTR.'],
    [11, 'TRANSFER_COMPLETION_STAT', 'Transfer Descriptor with IOC=1 completed (re-asserts if CR_SW_DEQ_PTR != CR_DEQ_PTR on write!).'],
    [10, 'RING_OP_STAT', 'Bundle transitioned between RUNNING, STOPPED, or ABORTED.'],
    [9, 'TRANSFER_ERR_STAT', 'Transfer failed; bundle RS cleared to 0.'],
    [6, 'IBI_RING_FULL_STAT', 'IBI Status Ring or Data Chunk pool exhausted (incoming IBIs truncated/NACKed).'],
    [5, 'TRANSFER_ABORT_STAT', 'Bundle transfer aborted.']] },
  { off: 0x20, name: 'RH_STATUS / RH_CONTROL (+0x20 / +0x24)', desc: 'RH_STATUS: [3] LOCKED, [2] ABORTED, [1] RUNNING, [0] ENABLED. RH_CONTROL: [2] ABORT, [1] RS (Run/Stop), [0] ENABLE (0→1 resets HW pointers to 0).' },
  { off: 0x28, name: 'RH_OPERATION1 (Bundle +0x28, SW-owned)', desc: 'RMW hazard: all 3 driver-written pointers share one DWORD — always preserve sibling fields!', fields: [
    ['23:16', 'IBI_DEQ_PTR', 'Driver IBI Status consumer pointer (0 .. IBI_STATUS_RING_SIZE−1).'],
    ['15:8', 'CR_SW_DEQ_PTR', 'Driver Response consumer pointer — defines Command Ring full boundary ((CR_ENQ_PTR+1)%N == CR_SW_DEQ_PTR)!'],
    ['7:0', 'CR_ENQ_PTR', 'Driver Command producer pointer — writing a new value rings the DMA doorbell!']] },
  { off: 0x2c, name: 'RH_OPERATION2 (Bundle +0x2C, HW-owned)', desc: 'Read-only controller pointers.', fields: [
    ['23:16', 'IBI_ENQ_PTR', 'Hardware IBI Status producer pointer.'],
    ['7:0', 'CR_DEQ_PTR', 'Hardware Command consumer & Response producer pointer.']] },
  { off: 0x30, name: 'RH_*_RING_BASE_LO/HI & _SG (+0x30..+0x5C)', desc: '64-bit base addresses for Command (0x30), Response (0x38), IBI Status (0x40), and IBI Data (0x48) rings, plus Scatter-Gather control (0x50..0x5C: [31] BLP, [15:0] LIST_SIZE).' },
];

// ---------- Extended Capabilities Linked List (HCI v1.2 §7.7) ----------
export const EXT_CAPS = [
  { capId: 0x01, name: 'Hardware Identification (4 DWs)', desc: '+0x04 COMP_MANUFACTURER (MIPI Vendor ID), +0x08 COMP_VERSION, +0x0C COMP_TYPE (Product ID).', fields: [
    ['31:24', 'reserved', '0 in EXTCAP_HEADER (+0x00).'],
    ['23:8', 'CAP_LENGTH', '0x0004 DWORDs (next capability at curr_offset + 4 × CAP_LENGTH).'],
    ['7:0', 'CAP_ID', '0x01 = Hardware Identification.']] },
  { capId: 0x02, name: 'Controller Config (2 DWs)', desc: 'Advertises supported controller roles in +0x04 CONTROLLER_CONFIG.', fields: [
    ['5:4', 'OPERATION_MODE', '1 = Active Controller only; 3 = Active + Secondary (Standby) Controller; 0/2 reserved in v1.2.']] },
  { capId: 0x03, name: 'Multi-Bus Instance (2 + N DWs)', desc: 'Instance 0 only: lists byte offsets from BAR0/BASE 0x0 to up to 14 additional HCI instances (+0x08 + 4×(k−1)).', fields: [
    ['3:0', 'INSTANCE_COUNT', 'Number of additional HCI bus instances (total instances − 1).']] },
  { capId: 0x0a, name: 'Target IBI Credit Counters (3 + N DWs, v1.2)', desc: 'Per-DAT-slot hardware IBI flow control (+0x04 TABLE, +0x08 CONFIG, +0x0C + 4×i TARGET_CREDIT_i). Overrides DAT.IBI_REJECT when R/S=1!', fields: [
    [31, 'CREDIT_INCR', 'TARGET_CREDIT_i: add CREDIT_COUNT (clamped; if count was 0 → auto-sends ENEC ENINT!).'],
    [30, 'CREDIT_DECR', 'TARGET_CREDIT_i: subtract CREDIT_COUNT (if count hits 0 → auto-sends DISEC DISINT!).'],
    [16, 'TERM_READ_ZERO_CREDIT', '1 = Abort active IBI/Auto-read immediately on hitting 0 credits and set ERROR=1; 0 = finish read then DISEC.'],
    ['15:0', 'CREDIT_COUNT', 'Reads live remaining credits; write delta for INCR/DECR (posts top-priority STATUS_TYPE=001 CREDIT_ACK).']] },
  { capId: 0x0b, name: 'Dead Bus Recovery (2 DWs, v1.2)', desc: '+0x04 DBR_ENGAGE configures MIPI_CMD=0xD (DBR_PROC=2) watchdog takeover parameters.', fields: [
    ['22:16', 'DBR_IBI_ADDRESS', 'Address driven during DBR probe when DBR_MODE=1.'],
    ['9:8', 'DBR_ASX_TIMING', 'Must be 3 (50 ms ENTAS3 tCAS max watchdog).'],
    ['6:4', 'DBR_MODE', '0 = Quick release, 1 = IBI addr, 2 = Hot-Join 0x02, 3 = CR device addr, 4 = impl-defined.'],
    ['3:0', 'DBR_VERIF_KEY', 'Safety key: MUST be written as 0xD or write is ignored!']] },
  { capId: 0x0c, name: 'Debug Specific (6 DWs, v1.2)', desc: 'Live PIO queue/buffer fill levels (+0x04/+0x08), bus FSM & pin levels (+0x0C), CE2 counter (+0x10), and Scheduled Cmd fault ID (+0x14).', fields: [
    ['27:24', 'CMD_TID', 'PRESENT_STATE_DEBUG (+0x0C): active Transaction ID.'],
    ['21:16', 'BCL_TFR_ST_STATUS', 'Low-level bus transfer sub-state (0x00 IDLE .. 0x13 HALT, 0x14 IBI_READ).'],
    ['13:8', 'BCL_TFR_STATUS', 'Transfer state (0x0 IDLE .. 0xE IBI, 0xF HALTED).'],
    [1, 'SDA_LINE_LEVEL', 'Live sampled SDA pin level.'],
    [0, 'SCL_LINE_LEVEL', 'Live sampled SCL pin level.']] },
  { capId: 0x0d, name: 'Scheduled Commands HT1 — Simple Table (v1.2)', desc: 'Up to 16 single-command periodic entries across a 32-tick SCHEDULE_MASK horizon (highest scheduled priority).', fields: [
    [31, 'R/S', 'SCHEDULE_CONFIG (+0x0C): 1 = Run periodic scheduler; cleared automatically on global HC_CONTROL.ABORT.'],
    ['23:20', 'COUNT', 'Active table entries − 1 (0..15).'],
    ['19:0', 'TICK_TIME', 'Base tick interval (equals CLOCK_RESOLUTION for a 1.0 ms tick).']] },
  { capId: 0x0e, name: 'Scheduled Commands HT2 — Command Sequence (v1.2)', desc: 'Runs a 2–8 command sequence iterated across up to 16 targets in TARGET_MASK (DEV_INDEX=1 substituted per target!).' },
  { capId: 0x0f, name: 'Scheduled Commands HT3 — DMA Schedule Buffer (v1.2)', desc: 'Executes ≤255 Transfer Descriptors from host memory; RESPONSE_STEERING=1 writes RX data directly into each TD\'s buffer & sets EXECUTED (W1C)!' },
  { capId: 0x12, name: 'Standby Controller Mode (14 DWs, v1.2)', desc: 'Full Secondary Controller target state machine: autonomous GETCAPS/GETSTATUS(PRECR)/GETACCCR, DEFTGTS capture (STATUS_TYPE=111), Simple CRR, and 100 µs CE3 monitor.', fields: [
    ['31:30', 'STBY_CR_ENABLE_INIT', '00 = Disabled, 01 = ACM_INIT (Active), 10 = SCM_RUNNING (Standby), 11 = SCM_HOT_JOIN (emit HJ then 10).'],
    ['15:13', 'DAA_ENABLE_MASK', '[15] ENTDAA, [14] SETDASA, [13] SETAASA participation while in Standby.'],
    [12, 'TARGET_XACT_ENABLE', '1 = Accept private target read/write transactions via Vendor TTI.'],
    ['10:8', 'BCAST_CCC_IBI_RING', 'DMA Ring Bundle receiving captured DEFTGTS / DEFGRPA broadcast CCCs (STATUS_TYPE=111).'],
    [5, 'CR_REQUEST_SEND', 'Write 1 to trigger a Simple Controller Role Request ({own_DA, W}) on the bus.'],
    [4, 'HANDOFF_DEEP_SLEEP', 'Sticky: sets GETSTATUS(PRECR) bit 0 telling Active Ctrl to re-send DEFTGTS/DEFGRPA.'],
    [3, 'PRIME_ACCEPT_GETACCCR', 'Primed to accept role return after handing off.'],
    [2, 'ACR_FSM_OP_SELECT', 'Role direction vector: 1 = Active/accepting GETACCCR; 0 = Preparing handoff via MIPI_CMD=0x7.'],
    [1, 'HANDOFF_DELAY_NACK', 'W1C: auto-set by HW on receiving DEFTGTS/DEFGRPA; NACKs GETACCCR until driver parses list and clears!']] },
  { capId: 0xc0, name: 'Vendor Specific (0xC0–0xCF · rtl/i3c_hci @0x300)', desc: 'Vendor extensions (TTI, rate throttling, custom timing). In rtl/i3c_hci.sv @0x300 (CAP_LENGTH=4): programmable t_pp/t_od (+0x04), t_hold/sta/sto (+0x08), t_buf (+0x0C), followed by End Marker 0x00 @0x310.' },
];
