import { V, B12, H12, RTLB, D, $, esc } from '../lib/ui.js';

const QUESTIONS = [
  ['Foundations', 'In which phase may several devices drive SDA simultaneously without bus contention?',
    ['Push-pull data phase', 'Open-drain address header after START', 'Write parity T-bit', 'Target address header after Sr'], 1,
    'Open-drain drivers only pull low (wired-AND), making multi-transmitter IBI and 64-bit ENTDAA arbitration collision-free.'],
  ['Foundations', 'Why must the very first 7E/W broadcast header after reset use tHIGH_INIT ≥ 200 ns (Basic v1.2 Table 49)?',
    ['To charge the 50 pF bus pull-up', 'So dual-mode I3C targets starting with a 50 ns I2C spike filter enabled see 7E/W and disable their filter', 'Because SCL is open-drain at boot', 'To trigger a Target Reset'], 1,
    'Dual-mode targets may boot with their 50 ns spike filter active; a ≥200 ns high pulse ensures they decode 7E/W, ACK it, and switch their filter off.'],
  ['Foundations', 'A controller writes SDR data byte 0x03. What value is driven on the T-bit?',
    ['0', '1'], 1,
    '0x03 has two 1s (even). SDR write T-bit is odd parity (~^data), so T = 1 makes three 1s total.'],
  ['Foundations', 'During a private SDR read, the target drives T = 0 after a byte. What does that indicate?',
    ['Odd parity mismatch', 'End-of-data: this was the final byte from the target', 'Target requests clock stretching', 'More bytes follow'], 1,
    'On SDR reads, the target drives T = 1 when more bytes are available and T = 0 on the final byte.'],
  ['Foundations', 'Which Legacy I2C LVR[7:5] category forces the entire I3C bus down to I2C Fm/Fm+ rates and forbids HDR?',
    ['Index 0 (000: has 50 ns spike filter)', 'Index 1 (001: no filter, tolerates max fSCL)', 'Index 2 (010: no filter, does not tolerate fast fSCL)', 'All legacy I2C devices'], 2,
    'Only LVR[7:5] = 010 (Index 2) throttles the bus to Fm/Fm+; Index 0 devices coexist with full 12.5 MHz SDR and HDR when tDIG_H_MIXED stays within 32–45 ns.'],
  ['Foundations', 'Why are the seven addresses 0x3E, 0x5E, 0x6E, 0x76, 0x7A, 0x7C, and 0x7F permanently banned as dynamic addresses?',
    ['They are I2C 10-bit prefixes', 'Each is 1 bit-flip away from 0x7E; seeing any of them with RnW=0 triggers Target Error TE0', 'They are reserved for Hot-Join', 'They lack odd parity'], 1,
    'If a single bit flips on 7E/W (e.g. an ENTHDRx frame), targets must detect TE0 and wait for the HDR Exit Pattern rather than mistaking HDR traffic for a private write.'],
  ['Foundations', 'In I3C Basic v1.2, what is the normative target clock-to-data turnaround limit tSCO, and what must slower targets do?',
    ['≤ 8 ns; slower targets stretch SCL', '≤ 20 ns; targets with tSCO > 20 ns must set BCR[0]=1 and report class 7 in GETMXDS', '≤ 50 ns; no action required', '≤ 12 ns fixed for all chips'], 1,
    'Basic v1.2 Table 50 specifies tSCO ≤ 20 ns; slower devices set BCR[0]=1 and report GETMXDS maxRd[5:3] = 7 (private agreement).'],
  ['Foundations', 'Under optional feature F009 (Basic v1.2 §6.10), where may an SDR controller legally stall SCL low?',
    ['Anywhere on any bit indefinitely', 'Only targets stretch SCL in SDR', 'Up to 100 µs at ACK/NACK, write T-bit, or read T-bit, and up to 15 ms at DAA DA[6]', 'Only during STOP'], 2,
    'Targets never stretch SCL in SDR, whereas an F009 controller may stall SCL low up to 100 µs at ACK/T-bits and 15 ms at the first ENTDAA assigned address bit.'],

  ['Protocol', 'Three unaddressed targets join ENTDAA. Which target receives the first dynamic address?',
    ['Highest 48-bit PID', 'Numerically lowest 64-bit {PID, BCR, DCR}', 'Target closest to the pull-up', 'Lowest DCR class code'], 1,
    'Open-drain wired-AND carries 0 over 1 MSB-first across all 64 bits, so the lowest 64-bit {PID, BCR, DCR} survives round 1.'],
  ['Protocol', 'According to I3C Basic v1.2 §4.3.4.2 step 9, how does the controller drive the 7-bit dynamic address + odd PAR bit during ENTDAA?',
    ['Push-pull at 12.5 MHz', 'Open-drain timing', 'Ternary symbols', 'LSB-first without parity'], 1,
    'During ENTDAA, the 7-bit assigned dynamic address and its odd PAR bit are clocked in open-drain mode.'],
  ['Protocol', 'Which operation is strictly FORBIDDEN on a Group Address (SETGRPA, Basic v1.2 §4.3.4.4)?',
    ['Multicast private SDR write', 'Multicast ENEC or ENTASx', 'Private read, direct GET CCC, or target IBI using the group address', 'Broadcast RSTDAA clearing all groups'], 2,
    'Group addresses are strictly multicast write-only: reads, direct GET CCCs, and group-address IBIs are prohibited.'],
  ['Protocol', 'In a Direct CCC with a Defining Byte (such as RSTACT 0x9A or GETCAPS 0x95 Format 2), where is the Defining Byte transmitted?',
    ['After Sr + target DA', 'Immediately after the CCC command byte, BEFORE the first Repeated START (Sr)', 'After the payload data', 'In place of 7E/W'], 1,
    'The Defining Byte always follows the CCC byte in the broadcast preamble before Sr + DA/RnW.'],
  ['Protocol', 'What does Mandatory Data Byte (MDB) 0xAE (MDB[7:5] = 3\'b101) signify in I3C Basic v1.2 §5.5?',
    ['Vendor test mode', 'Pending Read Notification (e.g. an MCTP packet awaiting a private/Auto-Command read)', 'Controller Role Request', 'Target Reset request'], 1,
    'Interrupt Group 3\'b101 is Pending Read Notification (0xAE = MCTP packet ready), which pairs directly with HCI Auto-Command reads.'],
  ['Protocol', 'Why must RSTACT (0x2A/0x9A) and the 14-transition Target Reset Pattern be sent in the SAME frame (no STOP between them)?',
    ['To save 80 ns of bus time', 'Because targets clear their configured RSTACT action on the first SCL falling edge after a START (not Sr)', 'Because STOP disables open-drain pull-ups', 'Only broadcast CCCs allow STOP'], 1,
    'Basic v1.2 §4.3.9.3 mandates clearing armed RSTACT state on the first SCL fall after START, so an intervening STOP + START erases the reset configuration!'],
  ['Protocol', 'How many SDA edges while SCL is held low distinguish the HDR Restart Pattern, HDR Exit Pattern, and Target Reset Pattern?',
    ['1, 2, and 4 edges', 'Restart = 2 falls + 2 rises (ends high); Exit = 4 falls (ends low) + P; Target Reset = 14 transitions (7 falls + 7 rises, ends high) + Sr + P', 'All three use 8 falling edges', 'Exit uses SCL pulses while SDA is low'], 1,
    'All three hold SCL low while toggling SDA: Restart has 2 falls/2 rises ending high; Exit has 4 falls followed by STOP; Target Reset has 14 transitions ending high + quiet tDIG_H + Sr + P.'],
  ['Protocol', 'Why does the HDR-DDR 16-bit Command Word set bit 0 (parity adjust) as the XOR of even bits [14:2]?',
    ['To indicate 16-bit addressing', 'To force PA0 = 1 so SDA is always high entering the open-drain PRE0 ACK/turnaround window', 'To clear the CRC-5 accumulator', 'To select dual-lane mode'], 1,
    'Forcing PA0 = 1 guarantees SDA ends high on the final command bit so switching to the open-drain pull-up for PRE0 produces zero glitch.'],
  ['Protocol', 'What polynomial and initial value compute the 5-bit CRC in an HDR-DDR CRC Word (Basic v1.2 §6.2.3.6)?',
    ['x^5 + x^2 + 1, init 0x1F (MSB-first over Command + Data 16-bit payloads)', 'x^5 + x^4 + 1, init 0x00 over preambles only', 'CRC-8-CCITT truncated to 5 bits', 'XOR of PA1 and PA0 bits'], 0,
    'HDR-DDR uses poly x^5 + x^2 + 1 initialized to 5\'h1F across the 16-bit Command and Data payloads (excluding preambles and parity), framed after token 4\'hC and followed by setup bit 1.'],
  ['Protocol', 'In HDR-BT (ENTHDR3 0x23), how does the receiver confirm that the CRC-16 or CRC-32 block matched?',
    ['By sending an SDR GETSTATUS frame', 'By pulling b1 low during the CRC Block\'s final Transition_Verify byte', 'By stretching SCL for 50 ms', 'HDR-BT has no CRC acknowledgement'], 1,
    'In HDR-BT\'s 6-byte CRC Block, the receiver pulls the High-Z vote bit (b1) of Transition_Verify low on SDA[0] to confirm CRC verification in-band.'],
  ['Protocol', 'During Secondary Controller Handoff, what happens if the Active Controller follows GETACCCR (0x91) with Repeated START (Sr) instead of STOP?',
    ['Handoff completes faster', 'The handoff offer is cancelled; STOP is mandatory to initiate the 7-step SCL/pull-up overlap', 'The target resets', 'Both controllers drive data together'], 1,
    'Basic v1.2 §6.5.3.2 requires an immediate STOP after GETACCCR (with SDA held by the OD pull-up); issuing Sr cancels the role transfer.'],

  ['RTL', 'Why does rtl/i3c_cond_det.sv check (sda_q & ~sda & scl_q & scl) for START instead of just (sda_fall & scl)?',
    ['To save LUTs', 'To prevent false START detections when synchronized SCL and SDA edges arrive in the same oversampling clock cycle', 'To divide SCL by 2', 'Because SCL is active-low'], 1,
    'Requiring SCL to be high in both the previous and current oversampled cycles guarantees SCL was stable high across the SDA falling edge.'],
  ['RTL', 'In rtl/i3c_ctrl_biteng.sv, what do break-before-make and early=1 overlap handoff prevent?',
    ['FIFO overflow', 'Push-pull driver contention on SDA turnarounds and floating glitches on ACK→Write and Read T=0→Sr/P transitions', 'PID collisions', 'APB PSLVERR faults'], 1,
    'Dropping sda_oe immediately at SCL fall avoids fighting a fast target, while early=1 overlaps driving SDA=0 at SCL rise when ACK or T=0 sampled low.'],
  ['RTL', 'Why must a target hold SDA low until SCL falls after ACKing 7E/R in ENTDAA (unlike 7E/W where it releases at SCL rise)?',
    ['Because 7E/R is push-pull', 'Because targets immediately drive PID[47] next (no controller handoff); releasing early while SCL is high creates a false STOP!', 'To trigger CE2', 'To stretch SCL'], 1,
    'In ENTDAA, targets keep ownership after ACKing 7E/R to shift out their 64-bit ID; releasing SDA while SCL is high lets the pull-up create a rising SDA edge = false STOP!'],
  ['RTL', 'On which BCR bit must rtl/i3c_tgt_ccc.sv gate the 3rd byte (Max IBI Payload Size) of GETMRL (0x8C)?',
    ['BCR[1] (IBI Request Capable)', 'BCR[2] (IBI Payload)', 'BCR[0] (Max Data Speed)', 'BCR[5] (Advanced Capabilities)'], 1,
    'Basic v1.2 §4.3.7.3.8 includes the 3rd IBI payload-limit byte in GETMRL/SETMRL only when BCR[2] = 1 (IBIs carry payload).'],
  ['RTL', 'If a controller NACKs an IBI header that interrupted a queued command, how does rtl/i3c_ctrl.sv avoid live-lock?',
    ['By issuing STOP and retrying START + 7E/W forever', 'By issuing Repeated START (Sr, unarbitrated!) to run the queued command before the target can re-arbitrate', 'By asserting chip reset', 'By switching to I2C mode'], 1,
    'Issuing STOP would let the persistent IBI win arbitration again on the next START; chaining Sr (RESUME) executes the pending transfer without an arbitrable header.'],

  ['HCI', 'How does an HCI v1.2 Immediate Data Transfer descriptor send a Direct SET CCC with a Defining Byte and 0 payload bytes (e.g. Direct RSTACT 0x9A)?',
    ['It cannot; only DMA allows Defining Bytes', 'Set CP=1 and DTT = 5 (3\'b101), placing DEF_BYTE in DATA_BYTE_1 [39:32]', 'Put the Defining Byte in DEV_INDEX', 'Set RNW = 1'], 1,
    'TCRI / HCI v1.2 defines DTT = 5, 6, 7 in Immediate descriptors as Defining Byte in [39:32] + 0, 1, or 2 payload bytes in [47:40]/[55:48].'],
  ['HCI', 'What controls whether an early target read termination (T=0 before DATA_LENGTH) returns 0x0 SUCCESS vs 0x7 I3C_SHORT_READ_ERR?',
    ['The WROC bit', 'Bit 24 SRE (Short Read Error) in the Regular Data Transfer descriptor', 'HC_CONTROL.IBA_INCLUDE', 'DCT TABLE_INDEX'], 1,
    'When SRE = 0, a target ending a read early is a permitted short read (0x0 SUCCESS with actual length); when SRE = 1, hardware halts with 0x7 I3C_SHORT_READ_ERR.'],
  ['HCI', 'To which structures does HC_CONTROL.DATA_BYTE_ORDER_MODE apply in MIPI I3C HCI v1.2 (§6.8.3)?',
    ['Every MMIO register and command descriptor', 'Payload byte streams ONLY (XFER_DATA_PORT, PIO IBI payload DWORDs, DMA data buffers & IBI data chunks) — NEVER registers or descriptors', 'Only PCIe config space', 'Wire bit order (changes MSB-first to LSB-first)'], 1,
    'Registers and discrete descriptors (Command, Response, IBI Status, Transfer, Memory, DAT, DCT) never byte-swap; only data/IBI payload byte streams follow DATA_BYTE_ORDER_MODE.'],
  ['HCI', 'What happens if software performs an 8-bit or 16-bit write (PSTRB != 4\'b1111) to PIO COMMAND_QUEUE_PORT or XFER_DATA_PORT?',
    ['Hardware buffers bytes until 4 arrive', 'Rejected/dropped with bus error (e.g. APB4 PSLVERR / PCIe UR) with zero FIFO push/pop side effect', 'Zero-extends to 32 bits and pushes', 'Triggers SOFT_RST'], 1,
    'HCI v1.2 §9.2 mandates full 32-bit DWORD accesses on all four PIO mailbox ports so partial/speculative accesses never corrupt FIFO pointers.'],
  ['HCI', 'In HCI DMA mode, which pointer equation determines that a Command Ring of size N is FULL?',
    ['((CR_ENQ_PTR + 1) % N) == CR_DEQ_PTR', '((CR_ENQ_PTR + 1) % N) == CR_SW_DEQ_PTR', 'CR_ENQ_PTR == N', 'CHUNK_COUNTER == 0'], 1,
    'Command and Response rings are 1:1 coupled: software must check fullness against CR_SW_DEQ_PTR so it never overwrites a slot whose response hasn\'t been consumed yet!'],
  ['HCI', 'How does a DMA driver free 3 IBI data chunks in CHUNK_CONTROL.CHUNK_COUNTER when CHUNK_COUNT = 8 and cached counter = 7?',
    ['Write (7 + 3) % 8 = 2', 'Write 7 + 3 = 10 (plain monotonic addition with NO modulo!)', 'Write 0xFFFFFFFF to clear all chunks', 'Hardware frees chunks automatically on IBI_ENQ_PTR'], 1,
    'HCI v1.2 §6.6.3.2 specifies CHUNK_COUNTER as a monotonic non-wrapping addition (cached + CHUNKS); hardware computes modulo internally and advances its free count by the delta.'],
  ['HCI', 'What is the "Auto-Command zero-init trap" in a DAT entry when IBI_PAYLOAD = 1 and HC_CAPABILITIES.AUTO_COMMAND = 1?',
    ['Dynamic address becomes 0x7E', 'AUTOCMD_MASK = 0x00 and AUTOCMD_VALUE = 0x00 satisfies (MDB & 0) == 0, triggering an automatic read on EVERY IBI!', 'IBIs are NACKed', 'Ring 0 locks up'], 1,
    'Because (MDB & 0x00) == 0x00 is always true, drivers must set AUTOCMD_VALUE != 0 (e.g. 0xFF) with MASK = 0x00 when Auto-Command is disabled for an IBI-payload target.'],
  ['HCI', 'With HCI v1.2 Target IBI Credit Counting enabled (CREDIT_BYTE_COUNT = 2 → K = 8 B), an IBI arrives with 1 MDB + 10 extra bytes. How many credits does it cost, and what happens when credits hit 0?',
    ['1 credit total; nothing happens at 0', '1 (for IBI+MDB) + ceil(10 / 8) = 3 credits; hitting 0 automatically issues direct DISEC (DISINT)', '11 credits; controller resets', '2 credits; controller sends RSTDAA'], 1,
    'HCI §6.9.5 charges 1 credit for IBI + MDB plus 1 credit per K = 2^(CREDIT_BYTE_COUNT+1) extra/auto-read bytes (1 + 2 = 3), and automatically sends DISEC on 0 (and ENEC when replenished from 0!).'],
  ['HCI', 'In Scheduled Commands Handler Type 3 (HT3, ExtCap 0x0F), what does setting RESPONSE_STEERING = 1 accomplish?',
    ['Routes completions to PIO IBI_PORT', 'DMAs periodic read payloads directly into each Transfer Descriptor\'s host memory buffer without consuming IBI ring slots, latching EXECUTED = 1', 'Disables CRC checking', 'Forces 400 kHz I2C mode'], 1,
    'RESPONSE_STEERING = 1 places sensor read data straight into each TD\'s target buffer and sets EXECUTED (W1C) to prevent overwrite before the host consumes it.'],
  ['HCI', 'How does an HCI v1.2 controller in Standby Controller Mode (ExtCap 0x12) deliver a received DEFTGTS (0x08) broadcast to its local driver?',
    ['Writes it over the DCT', 'Asserts HANDOFF_DELAY_NACK = 1 (deferring GETACCCR) and queues payload via IBI port/ring with STATUS_TYPE = 111 (STBY_CR_BCAST_CCC)', 'Triggers SOFT_RST', 'Ignores DEFTGTS in hardware'], 1,
    'Standby hardware auto-sets HANDOFF_DELAY_NACK so handoff waits until software parses the target list delivered under STATUS_TYPE = 3\'b111 (STBY_CR_BCAST_CCC).'],
  ['HCI', 'Why is HCI DMA mode strictly forbidden in the USB I3C Device Class binding (HCI v1.2 §9.2.2, bInterfaceClass = 0x3C)?',
    ['USB is slower than 400 kHz', 'A USB peripheral cannot bus-master host system RAM directly; all commands, data, and IBIs travel over USB EP0 / Bulk / Interrupt endpoints', 'USB lacks 32-bit integers', 'USB forbids Hot-Join'], 1,
    'PCIe/AMBA controllers master host RAM directly for DMA rings, whereas USB-attached I3C bridges cannot DMA into host memory and must expose HCI over USB bulk/control transfers.'],
  ['HCI', 'Response DWORD 0x03000001 after an ENTDAA Address Assignment command with DEV_COUNT = 1 means…',
    ['Error 0x3 on TID 0', 'SUCCESS (ERR=0x0), TID=3, DATA_LENGTH=1: the DAT slot was assigned and at least one more unaddressed target remains on the bus', '1 byte read from I2C', 'Target NACKed SETDASA'], 1,
    'For ENTDAA (§8.4.1.1), Response DATA_LENGTH = 1 tells software at least one additional device ACKed 7E/R, so the driver allocates another DAT slot and issues ENTDAA again.'],
];

const quiz = {
  id: 'quiz',
  title: 'v1.2 Self-test (36 questions)',
  lede: 'Test your mastery across MIPI I3C Basic v1.2 Foundations & Protocol, Non-HCI SystemVerilog RTL, and MIPI I3C HCI v1.2.',
  xrefs: [
    { kind: 'spec', label: 'Spec Coverage Map', href: '#coverage' },
    { kind: 'rtl', label: '12 Graded RTL Labs', href: '#hci-rtl' },
  ],
  render(el) {
    const KEY = 'i3c-quiz-v12';
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { saved = {}; }
    const secs = [...new Set(QUESTIONS.map((q) => q[0]))];
    el.innerHTML = `
      <div class="card">
        <div class="row" style="margin:0;align-items:center">
          <div><label>Filter by track</label><select id="s"><option value="">All tracks (${QUESTIONS.length})</option>${secs.map((s) => `<option value="${esc(s)}">${esc(s)} (${QUESTIONS.filter((q) => q[0] === s).length})</option>`).join('')}</select></div>
          <button type="button" class="btn ghost" id="clr">Reset answers</button>
          <div style="flex:1;min-width:200px">
            <div id="score" class="mono" style="font-size:13px"></div>
            <div class="bar" style="margin:4px 0 0"><i id="qbar" style="width:0%"></i></div>
          </div>
        </div>
      </div>
      <div id="qs"></div>`;

    const draw = () => {
      const f = $('#s', el).value;
      $('#qs', el).innerHTML = QUESTIONS.map((q, i) => [q, i]).filter(([q]) => !f || q[0] === f).map(([q, i]) => `
        <div class="q card" data-i="${i}">
          <span class="crumbs">${esc(q[0])} · Question ${i + 1}</span>
          <div style="margin-top:4px"><b>${esc(q[1])}</b></div>
          <div class="opts">${q[2].map((o, j) => `<button type="button" class="opt ${saved[i] !== undefined ? (j === q[3] ? 'right' : j === saved[i] ? 'wrong' : '') : ''}" data-j="${j}">${esc(o)}</button>`).join('')}</div>
          <div class="expl">${saved[i] !== undefined ? (saved[i] === q[3] ? '<span class="ok"><b>✓ Correct.</b></span> ' : '<span class="bad"><b>✗ Incorrect.</b></span> ') + esc(q[4]) : ''}</div>
        </div>`).join('');
      const answered = Object.keys(saved).filter((k) => Number(k) < QUESTIONS.length).length;
      const right = Object.entries(saved).filter(([i, a]) => QUESTIONS[i] && QUESTIONS[i][3] === a).length;
      $('#score', el).textContent = `Score: ${right} / ${answered} correct (${answered}/${QUESTIONS.length} answered)`;
      $('#qbar', el).style.width = `${Math.round((100 * right) / QUESTIONS.length)}%`;
    };
    $('#qs', el).onclick = (e) => {
      const b = e.target.closest('button.opt');
      if (!b) return;
      const i = +b.closest('.q').dataset.i;
      if (saved[i] !== undefined) return;
      saved[i] = +b.dataset.j;
      try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* ignore */ }
      draw();
    };
    $('#clr', el).onclick = () => {
      saved = {};
      try { localStorage.removeItem(KEY); } catch { /* ignore */ }
      draw();
    };
    $('#s', el).onchange = draw;
    draw();
  },
};

const refs = {
  id: 'refs',
  title: 'Sources, specs & verification matrix',
  lede: 'How every claim, bitfield, waveform, and SystemVerilog lab in this platform is grounded and verified.',
  xrefs: [
    { kind: 'spec', label: '635/635 Spec Coverage Map', href: '#coverage' },
    { kind: 'rtl', label: 'Non-HCI Verification Bench', href: '#rtl-verif' },
    { kind: 'rtl', label: 'HCI v1.2 RTL & 23 System Tests', href: '#hci-rtl' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>1. Normative specifications covered section-by-section</h2>
    <table>
      <tr><th>Specification</th><th>Platform Coverage</th><th>Key v1.2 areas integrated across lessons &amp; tools</th></tr>
      <tr><td><b>MIPI I3C Basic Specification v1.2</b> (Non-HCI wire protocol)</td><td><b>328 / 328 sections</b> (<a href="#b-front">Chapters B0–B22</a>) ${B12()}</td><td>SDR &amp; overlap handoffs, LVR categories, <code>tHIGH_INIT</code>/<code>tSCO ≤ 20 ns</code>/F010 1.0 V electricals, F009 clock stalling, ENTDAA &amp; Group Addressing, full CCC catalog + Defining Bytes (<code>GETCAPS</code>, <code>RSTACT</code>, <code>ENDXFER</code>, <code>SETXTIME</code>, <code>MLANE</code>, <code>SETBUSCON</code>), 7-step Secondary Controller handoff, HDR-DDR CRC-5 &amp; HDR-BT CRC-16/32, TE0–TE6/CE0–CE3/DBR &amp; 14-edge Target Reset.</td></tr>
      <tr><td><b>MIPI I3C Host Controller Interface (HCI) v1.2</b></td><td><b>307 / 307 sections</b> (<a href="#h-overview">Chapters H1–H12</a>) ${H12()}</td><td>Core/PIO/DMA Ring/Extended Capability registers, Regular <code>SRE</code>, Immediate <code>DTT 0–7</code>, Internal Control <code>MIPI_CMD 0x0–0xD</code>, DAT/DCT, all 5 IBI Status types, 3-pointer CR rings + monotonic <code>CHUNK_COUNTER</code>, Scatter-Gather, Target IBI Credit Counting, Auto-Command, IBI Data Abort, Scheduled Commands (HT1–HT3), Standby Controller &amp; DBR, PCIe/USB/AMBA rules.</td></tr>
      <tr><td><b>Full MIPI I3C v1.2</b> (member extensions noted)</td><td>Flagged explicitly where withheld from Basic</td><td>HDR-TSP / HDR-TSL Ternary coding (F002), Bus Monitoring (F007), Device-to-Device Tunneling (F008), Sync/Async 1–3 Timing Control modes.</td></tr>
    </table>

    <h2>2. Executable hardware &amp; software verification</h2>
    <div class="grid2">
      <div class="card">
        <b>Repository SystemVerilog RTL &amp; Cocotb Regression</b> ${RTLB('55 system tests + 9 unit suites')}
        <ul>
          <li><code>rtl/i3c_*.sv</code>: 8-module non-HCI v1.2 controller &amp; target verified across 5 asynchronous clocks + 4-state <code>tri1</code> contention/parity monitor (32 system tests + constrained-random stress).</li>
          <li><code>rtl/i3c_hci*.sv</code>: 6-module APB4 PIO HCI v1.2 host controller verified via a Linux-style PIO driver (23 system tests + 3,000+ descriptor unit checks).</li>
          <li><code>labs/01..12</code>: 12 auto-extracted hands-on RTL labs graded by the exact same testbenches.</li>
        </ul>
      </div>
      <div class="card">
        <b>Linux Kernel Cross-Reference (<code>v6.8+</code>)</b> ${V('drivers/i3c')}
        <ul>
          <li><code>drivers/i3c/master/mipi-i3c-hci/</code> (<code>core.c</code>, <code>cmd_v1.c</code>, <code>pio.c</code>, <code>dma.c</code>, <code>dat_v1.c</code>, <code>dct_v1.c</code>, <code>ibi.h</code>, <code>ext_caps.c</code>).</li>
          <li><code>drivers/i3c/master.c</code> &amp; <code>include/linux/i3c/</code> (<code>ccc.h</code>, <code>device.h</code>, <code>master.h</code>): bus init ordering, restricted address bitmap, BCR/PID macros.</li>
          <li>Where v1.2 refined older v1.0/kernel definitions (e.g. <code>tSCO ≤ 20 ns</code>, 3-bit IBI <code>STATUS_TYPE</code>, <code>WROC</code>, read-only <code>DATA_BYTE_ORDER_MODE</code>), both the v1.2 spec rule and the kernel behavior are noted explicitly.</li>
        </ul>
      </div>
    </div>

    <h2>3. Modelling notes</h2>
    <ul>
      <li><b>Logical-time waveforms:</b> SVG waveforms render exact bit sequences, edge relationships (S, Sr, P, dual-edge DDR, 4-fall Exit, 2-fall Restart, 14-edge Target Reset), driver ownership, and OD/PP modes, compressed to uniform visual slot widths for readability. Use the timing calculators on the <a href="#bus">Bus</a>, <a href="#conditions">Conditions</a>, and <a href="#rtl-arch">RTL Architecture</a> pages for nanosecond &amp; clock-cycle budgeting.</li>
      <li><b>TCRI v1 (64-bit) descriptors:</b> HCI v1.2 exclusively uses 2-DWORD descriptors (<code>HC_CAPABILITIES.CMD_SIZE = 0</code>; Unified/v2.0 4-DWORD descriptors belong to the separate HCI v2.x track).</li>
    </ul>`;
  },
};

export const PRACTICE = [quiz, refs];
