import { V, B12, H12, RTLB, D, $, parseNum, esc, bitDiagram, stepper } from '../lib/ui.js';
import * as i3c from '../lib/i3c.js';
import * as H from '../lib/hci.js';
import { renderWave } from '../lib/wave.js';

const hx = (v, w = 8) => '0x' + BigInt(v).toString(16).toUpperCase().padStart(w, '0');
const dw = (v, i) => (v >> BigInt(32 * i)) & 0xffffffffn;

function activeFields(kind, vals) {
  if (kind === 'internal') return H.internalFieldsFor(vals.MIPI_CMD ?? 0);
  return H.DESCRIPTORS[kind].fields;
}

function buildDesc(kind, vals) {
  let v = 0n;
  for (const f of activeFields(kind, vals)) {
    v = H.setField(v, f, f.fixed !== undefined ? f.fixed : (vals[f.name] || 0));
  }
  return v;
}

// ---------- 1. HCI v1.2 Architecture, Init & System Bus ----------
const arch = {
  id: 'hci-arch',
  title: 'HCI v1.2 architecture, init & system bus',
  lede: 'How MIPI I3C HCI v1.2 layers above TCRI, dynamic section discovery, payload-only endianness, full-DWORD mailbox rules, and PCIe / USB / AMBA bindings.',
  xrefs: [
    { kind: 'spec', label: 'H1 · HCI Overview (§1–§5)', href: '#h-overview' },
    { kind: 'spec', label: 'H2 · Controller & Device Mgmt (§6.1–§6.4)', href: '#h-mgmt' },
    { kind: 'spec', label: 'H12 · System Bus PCIe/USB/AMBA (§9)', href: '#h-sys' },
    { kind: 'rtl', label: 'rtl/i3c_hci.sv (APB4 PIO)', href: '#hci-rtl' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>The HCI v1.2 software-hardware contract</h2>
    <div class="blocks" style="grid-template-columns: 1fr 34px 1fr 34px 1fr; align-items:center">
      <div class="blk"><b>Generic OS Driver (<code>mipi-i3c-hci</code>)</b>Enqueues 64-bit <b>TCRI Command Descriptors</b>, consumes 32-bit <b>Responses</b> &amp; <b>IBI Statuses</b></div>
      <div class="arrow">⇄</div>
      <div class="blk"><b>Transport Engine</b><b>PIO:</b> 4 full-DWORD mailbox ports + thresholds<br><b>DMA:</b> ≤8 Ring Bundles + Scatter-Gather + <code>CHUNK_COUNTER</code></div>
      <div class="arrow">⇄</div>
      <div class="blk"><b>Bus Engine &amp; Offloads</b><b>DAT</b>/<b>DCT</b>, ENTDAA/SETDASA, Auto-Command, IBI Credits, Scheduled Cmds, Standby/DBR</div>
    </div>
    <p>Software <b>never writes a raw target bus address into a transfer command</b>: it passes a 5-bit <code>DEV_INDEX</code> into the <b>Device Address Table (DAT)</b> (or <code>0</code> on Broadcast CCCs) ${H12('§6.4, §8.4')}.</p>

    <h2>Dynamic section discovery (<code>BASE + 0x30..0x40</code>)</h2>
    <p>Only the core operational/capability registers at <code>0x00–0x68</code> live at fixed offsets. Everything else is discovered dynamically via five section-offset registers ${H12('§7.1, §7.4')}:</p>
    <table>
      <tr><th class="mono">Offset &amp; Register</th><th>Layout &amp; v1.2 discovery rules</th></tr>
      <tr><td class="mono">0x30 DAT_SECTION_OFFSET</td><td><code>[11:0] TABLE_OFFSET</code> (<code>0</code> = memory-resident via <code>DEV_CTX_BASE_LO/HI @0x60</code>), <code>[18:12] TABLE_SIZE</code> (entries in v1.1/v1.2; DWORDs in v1.0!), <code>[31:28] ENTRY_SIZE</code> (<code>0</code> = 8 B).</td></tr>
      <tr><td class="mono">0x34 DCT_SECTION_OFFSET</td><td><code>[11:0] TABLE_OFFSET</code>, <code>[18:12] TABLE_SIZE</code>, <code>[23:19] TABLE_INDEX</code> (R/W next DCT slot filled by ENTDAA), <code>[31:28] ENTRY_SIZE</code> (<code>0</code> = 16 B).</td></tr>
      <tr><td class="mono">0x38 RING_HEADERS_SECTION_OFFSET</td><td><code>[15:0]</code> byte offset of <code>RHS_CONTROL</code> + <code>RH0..7_OFFSET</code> preamble (<code>0</code> = PIO-only silicon).</td></tr>
      <tr><td class="mono">0x3C PIO_SECTION_OFFSET</td><td><code>[15:0]</code> byte offset of PIO mailbox ports &amp; thresholds (<code>0</code> = DMA-only silicon; <b>blocked in hardware when <code>MODE_SELECTOR=0</code></b>!).</td></tr>
      <tr><td class="mono">0x40 EXT_CAPS_SECTION_OFFSET</td><td><code>[15:0]</code> byte offset of first <code>EXTCAP_HEADER</code> (walk via <code>curr + 4 × CAP_LENGTH</code> until <code>CAP_ID == 0x00</code>) ${H12('§7.7')}.</td></tr>
    </table>

    <h2>HCI v1.2 initialization lifecycle</h2>
    <ol class="steps" style="counter-reset:s">
      ${[
        'Read <code>HCI_VERSION @0x00</code> (<code>0x120</code> = v1.2), <code>HC_CAPABILITIES @0x0C</code>, <code>INT_CTRL_CMDS_EN @0x4C</code>, and walk the <code>EXT_CAPS_SECTION_OFFSET</code> linked list.',
        'Graceful reset: ensure DMA rings are stopped, wait until <code>RESET_CONTROL.SOFT_RST</code> reads <code>0</code>, write <code>1</code>, and poll until it self-clears to <code>0</code>.',
        'Mask top-level signals (<code>INTR_SIGNAL_ENABLE = 0</code>), enable status latches (<code>INTR_STATUS_ENABLE = 0xFFFFFFFF</code>), and inspect read-only <code>HC_CONTROL.DATA_BYTE_ORDER_MODE</code>.',
        'Select transport while <code>BUS_ENABLE = 0</code>: clear <code>HC_CONTROL.MODE_SELECTOR = 0</code> for DMA Ring Bundles (if <code>0x38 != 0</code>) or set <code>1</code> for PIO; read back to confirm.',
        'Zero the DAT (or configure <code>DEV_CTX_BASE_LO/HI</code>), self-assign a free dynamic address in <code>CONTROLLER_DEVICE_ADDR</code> with <code>DYNAMIC_ADDR_VALID = 1</code>.',
        'Configure PIO thresholds + <code>PIO_CONTROL.RS = 1</code>, OR allocate DMA ring buffers, set <code>CR_SETUP</code> / <code>IBI_SETUP</code>, and assert <code>RH_CONTROL.ENABLE = 1, RS = 1</code> (always enable Bundle 0 IBI ring for Hot-Join!).',
        'Select starting role (if Standby ExtCap <code>0x12</code> exists) and set <code>HC_CONTROL.BUS_ENABLE = 1</code>; run bus discovery (<code>RSTDAA → DISEC → SETDASA → ENTDAA</code>).',
      ].map((s) => `<li class="on">${s}</li>`).join('')}
    </ol>

    <h2>System bus bindings, mailbox width &amp; byte-order law (HCI v1.2 §6.8.3, §9)</h2>
    <div class="grid3">
      <div class="card">
        <b>Full-DWORD Mailbox Rule</b> ${H12('§9.2')}
        <p>Normal MMIO registers accept 8/16/32-bit accesses, but the four PIO ports (<code>+0x00..+0x0C</code>) have FIFO push/pop side effects: they <b>only accept full 32-bit accesses (<code>PSTRB == 4'b1111</code>)</b> in non-prefetchable (<code>Device-nGnRE</code>) memory. Partial writes are rejected (APB4 <code>PSLVERR</code> / PCIe UR) without touching the FIFO ${RTLB('i3c_hci.sv')}.</p>
      </div>
      <div class="card">
        <b>Payload-Only Endianness</b> ${H12('§6.8.3')}
        <p><code>HC_CONTROL.DATA_BYTE_ORDER_MODE</code> (read-only in v1.2; <code>0</code> = LE first wire byte in <code>[7:0]</code>, <code>1</code> = BE in <code>[31:24]</code>) applies <b>exclusively to payload byte streams</b> (<code>XFER_DATA_PORT</code>, IBI payload DWORDs, DMA data/IBI chunks) — <b>never</b> byte-swap registers or Command/Response/IBI Status/DAT/DCT descriptors!</p>
      </div>
      <div class="card">
        <b>PCIe, USB &amp; AMBA Profiles</b> ${H12('§9.2')}
        <p>• <b>PCIe:</b> Class <code>0x0C0A00</code>, entire map (+ multi-bus instances) in <b>BAR0</b>, Bus Master Enable for DMA.<br>
        • <b>USB:</b> Class <code>0x3C</code> — <b>HCI DMA mode is forbidden!</b> Uses EP0 + Bulk IN/OUT framing.<br>
        • <b>AMBA:</b> APB4/5 or AHB5 target port + AHB5/AXI DMA master.</p>
      </div>
    </div>`;
  },
};

// ---------- 2. Register & Extended Capability Explorer ----------
const regs = {
  id: 'hci-regs',
  title: 'Register & Extended Capability explorer',
  lede: 'Every HCI v1.2 Base, PIO, DMA Ring Header, and Extended Capability (§7.4–§7.7) register with interactive 32-bit field diagrams.',
  xrefs: [
    { kind: 'spec', label: 'H10a · Core Regs (§7.1–§7.4)', href: '#h-regs' },
    { kind: 'spec', label: 'H10b · PIO Regs (§7.5)', href: '#h-regs-pio' },
    { kind: 'spec', label: 'H10c · Ring Headers (§7.6)', href: '#h-regs-ring' },
    { kind: 'spec', label: 'H10d · Extended Caps (§7.7)', href: '#h-regs-ext' },
  ],
  render(el) {
    el.innerHTML = `
    <div class="row">
      <div><label>Register section</label><select id="sec">
        <option value="b">Base Operational &amp; Capability (0x00–0x68)</option>
        <option value="p">PIO Section (PIO_OFFSET + 0x00–0x30)</option>
        <option value="r">DMA Ring Headers (RHS_OFFSET &amp; Per-Bundle)</option>
        <option value="e">Extended Capabilities Linked List (CAP_ID 0x01–0xC0)</option>
      </select></div>
      <div><label>Filter registers &amp; fields</label><input id="f" size="26" placeholder="e.g. CREDIT, STBY, CHUNK, ABORT…"></div>
    </div>
    <div id="det"></div>
    <table id="t"></table>`;

    const draw = () => {
      const sec = $('#sec', el).value, q = $('#f', el).value.toLowerCase();
      const list = sec === 'b' ? H.REGS : sec === 'p' ? H.PIO_REGS : sec === 'r' ? H.RING_REGS : H.EXT_CAPS;
      const rows = list.filter((r) => !q || (r.name + ' ' + r.desc + ' ' + JSON.stringify(r.fields || '')).toLowerCase().includes(q));
      const col0 = sec === 'e' ? 'CAP_ID' : 'Offset';
      $('#t', el).innerHTML = `<thead><tr><th class="mono">${col0}</th><th>Register / Capability</th><th>Description</th></tr></thead><tbody>` + rows.map((r) => {
        const tag = sec === 'e' ? '0x' + r.capId.toString(16).toUpperCase().padStart(2, '0') : '+' + hx(r.off, 2);
        return `<tr data-n="${list.indexOf(r)}" style="cursor:${r.fields ? 'pointer' : 'default'}">
          <td class="mono">${tag}</td>
          <td class="mono"><b>${esc(r.name)}</b>${r.fields ? ' ▸' : ''}</td>
          <td>${esc(r.desc)}</td>
        </tr>`;
      }).join('') + `</tbody>`;

      $('#t', el).onclick = (e) => {
        const tr = e.target.closest('tr[data-n]');
        if (!tr) return;
        const r = list[tr.dataset.n];
        if (!r.fields) return;
        el.querySelectorAll('tr.hl').forEach((x) => x.classList.remove('hl'));
        tr.classList.add('hl');
        const fields = r.fields.map(([b, n, d]) => {
          const [hi, lo] = String(b).split(':').map(Number);
          return { name: n, hi, lo: lo ?? hi, desc: d };
        });
        $('#det', el).innerHTML = `<div class="card"><b class="mono">${esc(r.name)}</b> — <span class="muted">click any bit field to highlight</span><div id="bd"></div>
          <table><thead><tr><th class="mono">Bits</th><th class="mono">Field</th><th>Behavior</th></tr></thead><tbody>${fields.map((f) =>
            `<tr><td class="mono">${f.hi === f.lo ? f.hi : f.hi + ':' + f.lo}</td><td class="mono"><b>${esc(f.name)}</b></td><td>${esc(f.desc)}</td></tr>`).join('')}</tbody></table></div>`;
        bitDiagram($('#bd', el), fields, 32);
      };
    };
    el.querySelectorAll('input,select').forEach((x) => { x.oninput = draw; });
    draw();
    const firstRow = el.querySelector('tr[data-n="1"]') || el.querySelector('tr[data-n="0"]');
    if (firstRow) firstRow.click();
  },
};

// ---------- 3. Command Descriptor Builder & Decoder ----------
const PRESETS = {
  'Private write 2B → DAT[1] (Immediate, DTT=2)': ['immediate', { TID: 1, DEV_INDEX: 1, DTT: 2, MODE: 0, WROC: 1, TOC: 1, DATA_BYTE_1: 0x12, DATA_BYTE_2: 0x34 }],
  'Direct SET RSTACT (0x9A, DB=0x01) → DAT[1] (Immediate, DTT=5!)': ['immediate', { TID: 2, CMD: 0x9a, CP: 1, DEV_INDEX: 1, DTT: 5, WROC: 1, TOC: 0, DATA_BYTE_1: 0x01 }],
  'Internal Control: Emit 14-edge Target Reset Pattern (MIPI_CMD=0x4)': ['internal', { TID: 3, MIPI_CMD: 0x4, RESET_OP_TYPE: 0x0 }],
  'Internal Control: Role Handoff GETACCCR → DA 0x31 (MIPI_CMD=0x7, v1.2)': ['internal', { TID: 4, MIPI_CMD: 0x7, STBY_CR_DYN_ADDR: 0x31, HANDOFF_RETRY: 1 }],
  'Internal Control: Dead Bus Recovery probe (MIPI_CMD=0xD, v1.2)': ['internal', { TID: 5, MIPI_CMD: 0xd, DBR_PROC: 2, TRY_STANDBY: 1 }],
  'Direct GETCAPS (0x95, DBP=1, DB=0x5A TESTPAT) ← DAT[1] (Regular)': ['regular', { TID: 6, CMD: 0x95, CP: 1, DBP: 1, DEF_BYTE: 0x5a, DEV_INDEX: 1, RNW: 1, SRE: 1, WROC: 1, TOC: 1, DATA_LENGTH: 4 }],
  'Private read 16B ← DAT[2] (Regular, SRE=0 short read ok)': ['regular', { TID: 7, DEV_INDEX: 2, RNW: 1, SRE: 0, MODE: 0, WROC: 1, TOC: 1, DATA_LENGTH: 16 }],
  'ENTDAA 1-at-a-time starting at DAT[5] (Address Assignment)': ['addr', { TID: 8, CMD: 0x07, DEV_INDEX: 5, DEV_COUNT: 1, WROC: 1, TOC: 1 }],
  'Combo register read: sub-offset 0x10, 4 bytes ← DAT[1]': ['combo', { TID: 9, DEV_INDEX: 1, RNW: 1, OFFSET: 0x10, DATA_LENGTH: 4, WROC: 1, TOC: 1 }],
};

const desc = {
  id: 'hci-desc',
  title: 'Command descriptor builder & decoder',
  lede: 'Encode or decode all five 64-bit HCI v1.2 Command Descriptor types — including Regular SRE, Immediate DTT 5–7 Defining Bytes, and all Internal Control MIPI_CMD 0x0–0xD sub-commands.',
  xrefs: [
    { kind: 'spec', label: 'H11 · All Command Descriptors (§8.4)', href: '#h-data?sec=8.4' },
    { kind: 'spec', label: 'H7 · RSTACT & Bus Recovery (§6.15)', href: '#h-err?sec=6.15' },
    { kind: 'rtl', label: 'rtl/i3c_hci_cmd_dec.sv (Lab 08)', href: '#hci-rtl' },
  ],
  render(el) {
    el.innerHTML = `
    <p>HCI v1.2 uses 64-bit (2-DWORD) TCRI command descriptors (<code>HC_CAPABILITIES.CMD_SIZE = 0</code>). Bits <code>[2:0] CMD_ATTR</code> select the format, while <code>TID [6:3]</code>, <code>WROC [30]</code>, and <code>TOC [31]</code> stay at fixed positions across transfer formats ${H12('§8.4')}.</p>
    <div class="row">
      <div><label>Load Preset</label><select id="pre"><option value="">— custom —</option>${Object.keys(PRESETS).map((k) => `<option>${esc(k)}</option>`).join('')}</select></div>
      <div><label>Descriptor Format (CMD_ATTR)</label><select id="k">${Object.entries(H.DESCRIPTORS).map(([k, d]) => `<option value="${k}">${d.attr}: ${d.title}</option>`).join('')}</select></div>
    </div>
    <div class="card"><div id="use" class="muted"></div><div id="form" class="row"></div></div>
    <div class="card"><b>Encoded 64-bit Descriptor</b> &nbsp;<span class="mono" id="out"></span><div id="bd"></div><div class="fieldinfo" id="fi"><span class="muted">Click any field in the 64-bit diagram to inspect its exact HCI v1.2 rule.</span></div></div>
    <div class="card"><b>Reverse-Decode Raw DWORDs</b><div class="row"><div><label>DWORD0 (bits 31:0)</label><input id="d0" class="mono" size="13" placeholder="0x84010009"></div><div><label>DWORD1 (bits 63:32)</label><input id="d1" class="mono" size="13" placeholder="0x00003412"></div><button type="button" class="btn ghost" id="dec">Decode into builder</button></div><div id="decmsg"></div></div>
    <div class="card" id="bus"><b>Resulting I3C v1.2 Bus Activity</b><div id="busd" style="margin-top:4px"></div><div class="wave-wrap" id="w"></div></div>`;

    let kind = 'immediate';
    let vals = {};

    const form = () => {
      const d = H.DESCRIPTORS[kind];
      const fields = activeFields(kind, vals);
      const subSpec = kind === 'internal' ? H.INTERNAL_CMDS[vals.MIPI_CMD ?? 0] : null;
      $('#use', el).innerHTML = esc(d.use) + (subSpec ? `<br><b>${esc(subSpec.name)}:</b> ${esc(subSpec.desc)}` : '');

      $('#form', el).innerHTML = fields.filter((f) => f.fixed === undefined).map((f) => {
        const w = H.width(f), v = vals[f.name] || 0;
        if (f.name === 'MODE') return `<div><label>MODE [28:26]</label><select data-f="MODE">${H.MODES_I3C.map((m, i) => `<option value="${i}" ${i === v ? 'selected' : ''}>${i}: ${m}</option>`).join('')}</select></div>`;
        if (f.name === 'DTT') return `<div><label>DTT [25:23]</label><select data-f="DTT">${H.DTT_MODES.map((m, i) => `<option value="${i}" ${i === v ? 'selected' : ''}>${m}</option>`).join('')}</select></div>`;
        if (f.name === 'MIPI_CMD') return `<div><label>MIPI_CMD [11:8]</label><select data-f="MIPI_CMD">${Object.entries(H.INTERNAL_CMDS).map(([k, info]) => `<option value="${k}" ${Number(k) === v ? 'selected' : ''}>${esc(info.name)}</option>`).join('')}</select></div>`;
        if (w === 1) return `<div><label><input type="checkbox" data-f="${f.name}" ${v ? 'checked' : ''}> ${f.name} [${f.hi}]</label></div>`;
        return `<div><label>${f.name} [${f.hi}:${f.lo}]</label><input class="mono" data-f="${f.name}" size="${w > 8 ? 10 : 5}" value="${w > 3 ? '0x' + v.toString(16).toUpperCase() : v}"></div>`;
      }).join('');

      $('#form', el).querySelectorAll('[data-f]').forEach((x) => {
        const handler = () => {
          const fname = x.dataset.f;
          const f = activeFields(kind, vals).find((y) => y.name === fname);
          if (!f) return;
          let n = x.type === 'checkbox' ? (x.checked ? 1 : 0) : parseNum(x.value);
          if (Number.isNaN(n)) n = 0;
          vals[fname] = Math.min(Math.max(0, n), 2 ** H.width(f) - 1);
          if (fname === 'MIPI_CMD') { form(); return; }
          update();
        };
        x.oninput = handler;
        x.onchange = handler;
      });
      update();
    };

    const update = () => {
      const fields = activeFields(kind, vals);
      const v = buildDesc(kind, vals);
      $('#out', el).textContent = `DWORD0 = ${hx(dw(v, 0))}   DWORD1 = ${hx(dw(v, 1))}`;
      bitDiagram($('#bd', el), fields, 64, v, {
        onPick: (f) => {
          $('#fi', el).innerHTML = `<b class="mono">${esc(f.name)} [${f.hi}${f.hi !== f.lo ? ':' + f.lo : ''}] = 0x${H.getField(v, f).toString(16).toUpperCase()} (${H.getField(v, f)})</b><br>${esc(f.desc)}`;
        },
      });

      // Live v1.2 bus waveform preview
      const dev = 0x30 + (vals.DEV_INDEX || 0);
      const note = `DAT[${vals.DEV_INDEX || 0}] → DA ${i3c.hex(dev)}.`;
      let f = null, txt = '';
      if (kind === 'immediate') {
        const dtt = vals.DTT || 0;
        const hasDb = dtt >= 5;
        const payCount = hasDb ? dtt - 5 : dtt;
        const defByte = hasDb ? (vals.DATA_BYTE_1 || 0) : undefined;
        const rawBytes = hasDb
          ? ['DATA_BYTE_2', 'DATA_BYTE_3'].slice(0, payCount).map((k) => vals[k] || 0)
          : ['DATA_BYTE_1', 'DATA_BYTE_2', 'DATA_BYTE_3', 'DATA_BYTE_4'].slice(0, payCount).map((k) => vals[k] || 0);
        if (vals.CP) {
          const code = vals.CMD || 0;
          f = (code & 0x80) ? i3c.cccDirect(code, dev, 0, rawBytes, { defByte }) : i3c.cccBroadcast(code, rawBytes, { defByte });
          txt = `CP=1, DTT=${dtt} → ${code & 0x80 ? 'Direct' : 'Broadcast'} CCC ${i3c.hex(code)}${hasDb ? ` with Defining Byte ${i3c.hex(defByte)}` : ''} + ${payCount} payload byte(s). ${note}`;
        } else {
          f = i3c.privateWrite(dev, rawBytes);
          txt = `CP=0, DTT=${dtt} → Private write of ${payCount} inline byte(s). ${note}${hasDb ? ' (Warning: DTT 5–7 require CP=1!)' : ''}`;
        }
        if (!vals.TOC) txt += ' TOC=0 → holds bus open (no STOP) so the next command chains via Repeated START!';
      } else if (kind === 'regular') {
        const n = Math.min(vals.DATA_LENGTH || 0, 6);
        const bytes = Array.from({ length: n }, (_, i) => (0xa0 + i) & 0xff);
        const defByte = vals.DBP ? (vals.DEF_BYTE || 0) : undefined;
        if (vals.CP) {
          const code = vals.CMD || 0;
          f = (code & 0x80) ? i3c.cccDirect(code, dev, vals.RNW ? 1 : 0, bytes.length ? bytes : [0], { defByte }) : i3c.cccBroadcast(code, vals.RNW ? [] : bytes, { defByte });
          txt = `CP=1${vals.DBP ? `, DBP=1 (DEF_BYTE=${i3c.hex(defByte)})` : ''} → ${code & 0x80 ? 'Direct' : 'Broadcast'} CCC ${i3c.hex(code)}. ${note}`;
        } else {
          f = vals.RNW ? i3c.privateRead(dev, bytes.length ? bytes : [0]) : i3c.privateWrite(dev, bytes);
          txt = `CP=0 → Private ${vals.RNW ? 'read' : 'write'} (${vals.RNW ? `SRE=${vals.SRE || 0}` : 'TX FIFO'}). ${note} (Waveform caps preview at 6 bytes.)`;
        }
      } else if (kind === 'addr') {
        const n = Math.min(Math.max(1, vals.DEV_COUNT || 1), 3);
        const code = vals.CMD || 0x07;
        f = code === 0x87
          ? i3c.cccDirect(0x87, 0x50, 0, [dev << 1])
          : i3c.entdaa(Array.from({ length: n }, (_, i) => ({ name: `dev${i}`, pid: 0x04cc00010000n + BigInt(i), bcr: 0x27, dcr: 0x44 })), dev).frame;
        txt = `Address Assignment (${code === 0x87 ? 'SETDASA 0x87' : 'ENTDAA 0x07'}) across ${vals.DEV_COUNT || 1} DAT slot(s) starting at DAT[${vals.DEV_INDEX || 0}].`;
      } else if (kind === 'combo') {
        const fr = new i3c.Frame().S().header(0x7e, 0, { note: 'Broadcast 7E' }).ack(true).Sr().header(dev, 0, { od: false }).ack(true);
        if (vals['16_BIT_SUBOFFSET']) fr.wbyte((vals.OFFSET >> 8) & 0xff, 'Off hi');
        fr.wbyte((vals.OFFSET || 0) & 0xff, 'Off lo').Sr().header(dev, vals.RNW ? 1 : 0, { od: false }).ack(true);
        const n = Math.min(vals.DATA_LENGTH || 0, 4);
        for (let i = 0; i < n; i++) vals.RNW ? fr.rbyte(0x20 + i, i < n - 1) : fr.wbyte(0x20 + i);
        f = fr.P();
        txt = `Combo Phase 1 writes ${vals['16_BIT_SUBOFFSET'] ? '16' : '8'}-bit sub-offset; Phase 2 chains Sr + ${vals.RNW ? 'read' : 'write'}. ${note}`;
      } else {
        const mc = vals.MIPI_CMD ?? 0;
        if (mc === 0x4) {
          f = new i3c.Frame().targetResetPat().Sr().P();
          txt = `MIPI_CMD=0x4 (RESET_OP_TYPE=${vals.RESET_OP_TYPE || 0}): Controller emits the 14-transition Target Reset Pattern + Sr + STOP.`;
        } else if (mc === 0x5 && (vals.REC_RESET_PROC || 0) === 5) {
          f = new i3c.Frame().hdrExit().P();
          txt = 'MIPI_CMD=0x5 (REC_RESET_PROC=5): Emits 4-fall CE2 HDR Exit Pattern + STOP to rescue targets stuck in TE0/TE1.';
        } else if (mc === 0x7) {
          const rda = (vals.STBY_CR_DYN_ADDR || 0x31) & 0x7f;
          f = i3c.cccDirect(0x91, rda, 1, [(rda << 1) | i3c.oddParity(rda)]);
          txt = `MIPI_CMD=0x7: Sends direct GETACCCR (0x91) to ${i3c.hex(rda)}, verifies returned {DA, odd_parity} + STOP, transitions to Standby, and starts 100 µs CE3 monitor.`;
        } else {
          txt = `${(H.INTERNAL_CMDS[mc] || { name: 'Reserved MIPI_CMD' }).name}: Internal controller operation (no immediate SCL/SDA frame).`;
        }
      }
      $('#busd', el).textContent = txt;
      if (f) renderWave($('#w', el), f, { W: 18 }); else $('#w', el).innerHTML = '';
    };

    $('#k', el).onchange = () => { kind = $('#k', el).value; vals = {}; $('#pre', el).value = ''; form(); };
    $('#pre', el).onchange = () => {
      const p = PRESETS[$('#pre', el).value];
      if (!p) return;
      kind = p[0];
      vals = { ...p[1] };
      $('#k', el).value = kind;
      form();
    };
    $('#dec', el).onclick = () => {
      const a = BigInt(parseNum($('#d0', el).value) >>> 0), b = BigInt(parseNum($('#d1', el).value || '0') >>> 0);
      const v = a | (b << 32n);
      const k = H.attrOf(Number(a));
      if (!k) { $('#decmsg', el).innerHTML = `<p class="bad">CMD_ATTR = ${Number(a) & 7} is reserved (only 0, 1, 2, 3, and 7 exist in HCI v1.2).</p>`; return; }
      kind = k;
      vals = {};
      if (k === 'internal') {
        const mc = Number((v >> 8n) & 0xfn);
        vals.MIPI_CMD = mc;
        H.internalFieldsFor(mc).forEach((f) => { vals[f.name] = H.getField(v, f); });
      } else {
        H.DESCRIPTORS[k].fields.forEach((f) => { vals[f.name] = H.getField(v, f); });
      }
      $('#k', el).value = k;
      $('#pre', el).value = '';
      $('#decmsg', el).innerHTML = `<p class="ok">✓ Decoded as ${esc(H.DESCRIPTORS[k].title)}.</p>`;
      form();
    };
    $('#pre', el).value = Object.keys(PRESETS)[0];
    $('#pre', el).onchange();
  },
};

// ---------- 4. DAT, DCT, Response & All 5 v1.2 IBI Status Descriptors ----------
const tables = {
  id: 'hci-tables',
  title: 'DAT, DCT, response & v1.2 IBI statuses',
  lede: 'Build 64-bit DAT entries (including Auto-Command DWORD1), inspect the 16-byte DCT, and decode Response and all five HCI v1.2 IBI Status types.',
  xrefs: [
    { kind: 'spec', label: 'H11 · DAT/DCT/Response/IBI (§8.1–§8.6)', href: '#h-data' },
    { kind: 'rtl', label: 'rtl/i3c_hci_ibi.sv (Lab 12)', href: '#hci-rtl' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>Device Address Table (DAT) entry builder (64 bits = 8 bytes) ${H12('§8.1')}</h2>
    <div class="row">
      <div><label>Dynamic Addr</label><input id="da" class="mono" size="5" value="0x30"></div>
      <div><label>Static Addr</label><input id="sa" class="mono" size="5" value="0x00"></div>
      <div><label>RING_ID [28:26]</label><input id="rid" class="mono" size="3" value="0"></div>
      <div><label>NACK Retries</label><input id="rt" class="mono" size="3" value="1"></div>
      <div><label><input type="checkbox" id="i2c"> DEVICE (I2C)</label></div>
      <div><label><input type="checkbox" id="sir"> IBI_REJECT</label></div>
      <div><label><input type="checkbox" id="mr" checked> CRR_REJECT</label></div>
      <div><label><input type="checkbox" id="pl" checked> IBI_PAYLOAD</label></div>
      <div><label><input type="checkbox" id="ts"> TS (16B timestamps)</label></div>
    </div>
    <div class="row">
      <div><label>AUTOCMD_MASK [39:32]</label><input id="amk" class="mono" size="6" value="0x00"></div>
      <div><label>AUTOCMD_VALUE [47:40]</label><input id="avl" class="mono" size="6" value="0xFF"></div>
      <div><label>AUTOCMD_MODE [50:48]</label><input id="amd" class="mono" size="3" value="0"></div>
      <div><label>AUTOCMD_HDR_CODE [58:51]</label><input id="ahc" class="mono" size="6" value="0x80"></div>
    </div>
    <div id="acWarn"></div>
    <div class="mono" id="datv"></div><div id="datd"></div><div class="fieldinfo" id="dati"><span class="muted">Click any DAT bit field to view its HCI v1.2 specification rule.</span></div>

    <h2>Device Characteristics Table (DCT) entry (128 bits = 16 bytes, read-only) ${H12('§8.2')}</h2>
    <table><thead><tr><th>Location</th><th>Field</th><th>HCI v1.2 rule</th></tr></thead><tbody>${H.DCT_LAYOUT.map(([a, b, c]) => `<tr><td class="mono">${a}</td><td class="mono"><b>${b}</b></td><td>${c}</td></tr>`).join('')}</tbody></table>

    <h2>Response Descriptor decoder (32 bits) ${H12('§8.5')}</h2>
    <div class="row">
      <div><label>Response DWORD</label><input id="rs" class="mono" size="13" value="0x03000001"></div>
      <div><label>Quick example</label><select id="rsPre">
        <option value="0x03000001">0x03000001 — ENTDAA OK (TID=3, DATA_LENGTH=1: more devices remain!)</option>
        <option value="0x51000001">0x51000001 — NACK error (ERR=0x5, TID=1)</option>
        <option value="0x76000002">0x76000002 — Short Read Error (ERR=0x7 when SRE=1, 2B received)</option>
        <option value="0xC4000000">0xC4000000 — Handoff GETACCCR_PARITY / DBR SECONDARY_ROLE (0xC)</option>
      </select></div>
    </div>
    <div id="rsd"></div>

    <h2>IBI Status Descriptor decoder — all 5 HCI v1.2 <code>STATUS_TYPE</code>s ${H12('§8.6')}</h2>
    <div class="row">
      <div><label>IBI Status DWORD</label><input id="ib" class="mono" size="13" value="0x01006101"></div>
      <div><label>HCI v1.2 Status Type Preset</label><select id="ibPre">
        <option value="0x01006101">000 REGULAR_IBI: ACKed IBI from DA 0x30, 1B MDB</option>
        <option value="0x0B006004">001 CREDIT_ACK: Credit updated for DA 0x30 (LAST_STATUS=0, 4B count follows)</option>
        <option value="0x11001208">010 SCHEDULED_CMD: HT2 inst 0, seq cmd 2 completed (8B data)</option>
        <option value="0x21006110">100 AUTOCMD_READ: Separated Auto-Command read from DA 0x30 (16B)</option>
        <option value="0x3900FC0C">111 STBY_CR_BCAST_CCC: Captured DEFTGTS (0x7E/W, 12B) in Standby Mode</option>
      </select></div>
    </div>
    <div id="ibd"></div>`;

    const datFields = H.DAT_FIELDS;
    const upd = () => {
      let v = 0n;
      const da = parseNum($('#da', el).value) & 0x7f;
      const amk = parseNum($('#amk', el).value) & 0xff;
      const avl = parseNum($('#avl', el).value) & 0xff;
      const pl = $('#pl', el).checked ? 1 : 0;
      const set = (n, x) => { v = H.setField(v, datFields.find((f) => f.name === n), x); };
      set('DYNAMIC_ADDRESS', da); set('DYNADDR_PARITY', i3c.oddParity(da));
      set('STATIC_ADDRESS', parseNum($('#sa', el).value) & 0x7f);
      set('RING_ID', parseNum($('#rid', el).value) & 7);
      set('DEV_NACK_RETRY_CNT', parseNum($('#rt', el).value) & 3);
      set('DEVICE', $('#i2c', el).checked ? 1 : 0);
      set('IBI_REJECT', $('#sir', el).checked ? 1 : 0);
      set('CRR_REJECT', $('#mr', el).checked ? 1 : 0);
      set('IBI_PAYLOAD', pl);
      set('TS', $('#ts', el).checked ? 1 : 0);
      set('AUTOCMD_MASK', amk); set('AUTOCMD_VALUE', avl);
      set('AUTOCMD_MODE', parseNum($('#amd', el).value) & 7);
      set('AUTOCMD_HDR_CODE', parseNum($('#ahc', el).value) & 0xff);

      $('#acWarn', el).innerHTML = (pl && amk === 0 && avl === 0)
        ? `<div class="callout warn"><b>Auto-Command Zero-Init Trap (HCI §6.11)!</b> With <code>IBI_PAYLOAD=1</code> and <code>AUTOCMD_MASK=0x00, AUTOCMD_VALUE=0x00</code>, <code>(MDB &amp; 0) == 0</code> matches <b>every single IBI</b> on Auto-Command hardware! Set <code>AUTOCMD_VALUE = 0xFF</code> when Auto-Command is not wanted.</div>`
        : '';

      $('#datv', el).textContent = `DWORD0 = ${hx(dw(v, 0))}   DWORD1 = ${hx(dw(v, 1))}   (odd DYNADDR_PARITY for ${i3c.hex(da)} = ${i3c.oddParity(da)})`;
      bitDiagram($('#datd', el), datFields, 64, v, { onPick: (f) => { $('#dati', el).innerHTML = `<b class="mono">${esc(f.name)} [${f.hi}:${f.lo}]</b>: ${esc(f.desc)}`; } });

      const tbl = (fields, x) => `<table><thead><tr><th class="mono">Bits</th><th class="mono">Field</th><th class="mono">Value</th><th>Meaning</th></tr></thead><tbody>${fields.map((f) =>
        `<tr><td class="mono">${f.hi === f.lo ? f.hi : f.hi + ':' + f.lo}</td><td class="mono"><b>${esc(f.name)}</b></td><td class="mono">0x${H.getField(x, f).toString(16).toUpperCase()} (${H.getField(x, f)})</td><td>${esc(f.desc)}</td></tr>`).join('')}</tbody></table>`;

      const r = BigInt(parseNum($('#rs', el).value) >>> 0);
      const st = Number(r >> 28n);
      const errInfo = H.RESP_ERR[st] || ['RESERVED', 'Reserved status code.'];
      $('#rsd', el).innerHTML = tbl(H.RESP_FIELDS, r) + `<div class="fieldinfo"><b>ERR_STATUS ${i3c.hex(st, 1)} → ${esc(errInfo[0])}:</b> ${esc(errInfo[1])}</div>`;

      const b = BigInt(parseNum($('#ib', el).value) >>> 0);
      const fld = (n) => H.getField(b, H.IBI_FIELDS.find((f) => f.name === n));
      const addr = fld('TARGET_ADDR'), rnw = fld('TARGET_RNW'), type = fld('STATUS_TYPE'), sts = fld('IBI_STS');
      const ibiId = (addr << 1) | rnw;
      const tname = H.IBI_STATUS_TYPES[type] || 'Reserved STATUS_TYPE';
      let kindTxt;
      if (type === 0) kindTxt = rnw ? `In-Band Interrupt from DA ${i3c.hex(addr)}, ${sts ? 'NACKed' : 'ACKed'} by controller.`
        : addr === 2 ? `Hot-Join (0x02/W), ${sts ? 'NACKed' : 'ACKed'}.` : `Controller Role Request from DA ${i3c.hex(addr)}, ${sts ? 'NACKed' : 'ACKed'}.`;
      else if (type === 1) kindTxt = `Target IBI Credit Ack for DA ${i3c.hex(addr)}: ${sts ? 'DROPPED (prior credit update was still pending)' : 'UPDATED (next 32-bit data word holds {16\'d0, new_credit_count})'}.`;
      else if (type === 2) {
        const isHt23 = (ibiId >> 4) & 1;
        kindTxt = isHt23
          ? `Scheduled Command HT2/HT3 completion: Instance ${(ibiId >> 5) & 7}, Seq Cmd Index ${ibiId & 0xf}${fld('ERROR') ? ' (ERROR=1)' : ''}.`
          : `Scheduled Command HT1 Simple Table Entry ${ibiId & 0xf} completion${fld('ERROR') ? ' (ERROR=1)' : ''}.`;
      } else if (type === 4) kindTxt = `Separated Auto-Command Read payload from DA ${i3c.hex(addr)}, ${sts ? 'NACKed by target' : 'ACKed by target'}.`;
      else if (type === 7) kindTxt = `Standby Controller captured Broadcast CCC (0x7E/W, e.g. DEFTGTS / DEFGRPA) — parse payload & clear STBY_CR_CONTROL.HANDOFF_DELAY_NACK!`;
      else kindTxt = 'Reserved STATUS_TYPE.';
      $('#ibd', el).innerHTML = tbl(H.IBI_FIELDS, b) + `<div class="fieldinfo"><b>${esc(tname)}:</b> ${esc(kindTxt)}</div>`;
    };

    $('#rsPre', el).onchange = () => { $('#rs', el).value = $('#rsPre', el).value; upd(); };
    $('#ibPre', el).onchange = () => { $('#ib', el).value = $('#ibPre', el).value; upd(); };
    el.querySelectorAll('input').forEach((x) => { x.oninput = upd; });
    upd();
  },
};

// ---------- 5. PIO Queue Simulator ----------
function scen(name) {
  const d = (k, vals) => buildDesc(k, vals);
  if (name === 'write') {
    const c = d('immediate', { TID: 1, DEV_INDEX: 1, DTT: 2, WROC: 1, TOC: 1, DATA_BYTE_1: 0xab, DATA_BYTE_2: 0xcd });
    return [
      { who: 'SW', t: 'DAT[1] holds DA 0x30. Software writes 2 bytes (AB CD) using an <b>Immediate</b> descriptor (DTT=2) — no TX_DATA_PORT write needed.', q: { dat: ['DAT[1]: DA=0x30'] } },
      { who: 'SW', t: `Full-DWORD write <code>COMMAND_QUEUE_PORT ← ${hx(dw(c, 0))}</code>, then <code>${hx(dw(c, 1))}</code>.`, q: { cmd: ['DW0', 'DW1'], dat: ['DAT[1]: DA=0x30'] } },
      { who: 'HC', t: 'Executor pops 64-bit descriptor, looks up DAT[1] → 0x30, and transmits 7E/W → Sr → 0x30/W → AB+T → CD+T → P.', q: { dat: ['DAT[1]: DA=0x30'] }, wave: i3c.privateWrite(0x30, [0xab, 0xcd]) },
      { who: 'HC', t: 'TOC=1 → STOP. WROC=1 → pushes Response <code>0x01000000</code>; level bit <code>PIO_INTR_STATUS.RESP_READY_STAT</code> asserts.', q: { resp: ['0x01000000'], dat: ['DAT[1]: DA=0x30'] } },
      { who: 'SW', t: 'Pop <code>RESPONSE_QUEUE_PORT → 0x01000000</code> (ERR_STATUS=0x0 SUCCESS, TID=1). Queue empty.', q: { dat: ['DAT[1]: DA=0x30'] } },
    ];
  }
  if (name === 'read') {
    const c = d('regular', { TID: 2, DEV_INDEX: 1, RNW: 1, SRE: 0, WROC: 1, TOC: 1, DATA_LENGTH: 8 });
    return [
      { who: 'SW', t: 'Request up to 8 bytes from DAT[1] (0x30) using <b>Regular</b> transfer with <code>SRE=0</code> (short reads permitted).', q: {} },
      { who: 'SW', t: `Write <code>COMMAND_QUEUE_PORT ← ${hx(dw(c, 0))}, ${hx(dw(c, 1))}</code>. HC verifies free RX buffer ≥ 8 bytes before starting.`, q: { cmd: ['DW0', 'DW1'] } },
      { who: 'HC', t: 'Target sends 3 bytes (11 22 33) and drives read T-bit = 0 (early end-of-data).', q: { rx: ['0x00332211 (LE)'] }, wave: i3c.privateRead(0x30, [0x11, 0x22, 0x33]) },
      { who: 'HC', t: 'Because <code>SRE=0</code>, short read is <code>0x0 SUCCESS</code> with actual <code>DATA_LENGTH=3</code> (with <code>SRE=1</code> it would halt with <code>0x7 I3C_SHORT_READ_ERR</code>!).', q: { rx: ['0x00332211 (LE)'], resp: ['0x02000003'] } },
      { who: 'SW', t: 'Pop <code>RESPONSE_QUEUE_PORT → 0x02000003</code>, then pop 1 DWORD from <code>XFER_DATA_PORT</code> and keep 3 bytes.', q: {} },
    ];
  }
  if (name === 'daa') {
    const c = d('addr', { TID: 3, CMD: 0x07, DEV_INDEX: 4, DEV_COUNT: 1, WROC: 1, TOC: 1 });
    return [
      { who: 'SW', t: 'One-at-a-time ENTDAA (§8.4.1.1): pre-program DAT[4] with DA=0x08 (PAR=0) and reset <code>DCT_SECTION_OFFSET.TABLE_INDEX ← 0</code>.', q: { dat: ['DAT[4]: DA=0x08 PAR=0'] } },
      { who: 'SW', t: `Write <code>COMMAND_QUEUE_PORT ← ${hx(dw(c, 0))}, ${hx(dw(c, 1))}</code> (CMD=0x07 ENTDAA, DEV_INDEX=4, DEV_COUNT=1).`, q: { cmd: ['DW0', 'DW1'], dat: ['DAT[4]: DA=0x08 PAR=0'] } },
      { who: 'HC', t: 'Runs 1 round of 64-bit OD arbitration + assigns 0x08. Clocks next <code>Sr + 7E/R</code>: if a 2nd target ACKs, clocks its 64-bit ID then issues STOP (cannot stop mid-OD-ID!) and reports <code>DATA_LENGTH=1</code>.', q: { dat: ['DAT[4]: DA=0x08 PAR=0'] }, wave: i3c.entdaa([{ name: 'dev0', pid: 0x04cc00011000n, bcr: 0x27, dcr: 0x44 }], 0x08).frame },
      { who: 'HC', t: 'Writes PID/BCR/DCR/DA to DCT[0], increments <code>TABLE_INDEX → 1</code>, pushes Response <code>0x03000000</code> (0 = no devices remain).', q: { dct: ['DCT[0]: PID 04CC00011000 DA=08'], resp: ['0x03000000'] } },
      { who: 'SW', t: 'Reads DCT[0], registers device, sees <code>DATA_LENGTH=0</code> → discovery finished!', q: {} },
    ];
  }
  if (name === 'halt') {
    const c = d('regular', { TID: 4, DEV_INDEX: 2, RNW: 0, WROC: 1, TOC: 1, DATA_LENGTH: 8 });
    return [
      { who: 'SW', t: 'Software pushes 2 TX DWORDs into <code>XFER_DATA_PORT</code> and enqueues an 8-byte Regular write to DAT[2] (0x32), followed by another queued command TID=5.', q: { cmd: ['TID=4 (8B wr)', 'TID=5 (next)'], rx: ['TX: DW0', 'TX: DW1'] } },
      { who: 'BUS', t: 'Target 0x32 is offline and NACKs its address! Controller emits STOP.', q: { cmd: ['TID=5 (held)'], rx: ['TX: DW0 (stale!)', 'TX: DW1 (stale!)'] }, wave: new i3c.Frame().S().header(0x7e, 0).ack(true).Sr().header(0x32, 0, { od: false }).ack(false).P() },
      { who: 'HC', t: 'Pushes Response <code>0x54000008</code> (ERR=0x5 NACK, TID=4, 8B unsent), latches sticky <code>TRANSFER_ERR_STAT</code>, and <b>HALTS queue (<code>HC_CONTROL.RESUME</code> reads 1 = SUSPENDED)</b>.', q: { cmd: ['TID=5 (held)'], resp: ['0x54000008 (NACK)'], rx: ['TX: DW0 (stale)', 'TX: DW1 (stale)'] } },
      { who: 'SW', t: 'Reads Response, flushes orphaned TX data via <code>RESET_CONTROL.TX_FIFO_RST = 1</code>, clears W1C <code>TRANSFER_ERR_STAT</code>, then writes <code>HC_CONTROL.RESUME = 1</code> so TID=5 runs cleanly!', q: { cmd: ['TID=5 (resumed!)'] } },
    ];
  }
  return [
    { who: 'BUS', t: 'DAT[1] (0x30) has <code>IBI_REJECT=0, IBI_PAYLOAD=1</code>. Target pulls SDA low on Bus Available.', q: {} },
    { who: 'HC', t: 'Controller clocks 0x30/R, verifies room in IBI queue, ACKs, and buffers MDB 0xAE until T=0 before posting status (status needs final length!).', q: {}, wave: i3c.ibi([{ name: 'T', addr: 0x30 }], { ackIt: true, mdb: 0xae }).frame },
    { who: 'HC', t: 'Pushes IBI Status <code>0x01006101</code> + payload DWORD <code>0x000000AE</code>; asserts <code>IBI_STATUS_THLD_STAT</code>.', q: { ibi: ['status 0x01006101', 'data 0x000000AE'] } },
    { who: 'SW', t: 'Pops status from <code>IBI_PORT</code> (LAST_STATUS=1, DATA_LENGTH=1), then pops 1 payload DWORD → MDB 0xAE (Pending Read Notification!).', q: {} },
  ];
}

const flow = {
  id: 'hci-flow',
  title: 'PIO queue & error-halt simulator',
  lede: 'Step through software mailbox writes, hardware queue transitions, bus waveforms, and error-halt RESUME recovery.',
  xrefs: [
    { kind: 'spec', label: 'H3 · PIO Queues (§6.5)', href: '#h-pio' },
    { kind: 'spec', label: 'H7 · Error Halt & RESUME (§6.13)', href: '#h-err' },
    { kind: 'rtl', label: 'rtl/i3c_hci_exec.sv (Lab 11)', href: '#hci-rtl' },
  ],
  render(el) {
    el.innerHTML = `
    <div class="row"><div><label>PIO Scenario</label><select id="sc">
      <option value="write">1 · Private Write (Immediate DTT=2)</option>
      <option value="read">2 · Private Read with Early T=0 (Regular, SRE=0)</option>
      <option value="daa">3 · One-at-a-Time ENTDAA (Address Assignment)</option>
      <option value="ibi">4 · Target IBI with MDB Payload</option>
      <option value="halt">5 · Target NACK → Queue Halt → TX_FIFO_RST → RESUME</option>
    </select></div></div>
    <div class="grid2">
      <div id="st"></div>
      <div><div class="card">
        <b>Command Queue</b><div class="queue" id="qc"></div>
        <b>Response Queue</b><div class="queue" id="qr"></div>
        <b>TX / RX Data Buffers</b><div class="queue" id="qx"></div>
        <b>IBI Queue (Status + Payload)</b><div class="queue" id="qi"></div>
        <b>DAT / DCT State</b><div class="queue" id="qt"></div>
      </div></div>
    </div>
    <div class="wave-wrap" id="w"><span class="muted">Advance to a bus-active step to inspect its live I3C waveform.</span></div>`;

    const run = () => {
      const steps = scen($('#sc', el).value);
      stepper($('#st', el), steps.map((s) => `<b>${s.who}</b> · ${s.t}`), (i) => {
        const q = i >= 0 ? steps[i].q : {};
        const put = (id, items, cls) => { $(id, el).innerHTML = (items || []).map((x) => `<span class="qitem ${cls}">${esc(x)}</span>`).join('') || '<span class="muted">empty</span>'; };
        put('#qc', q.cmd, ''); put('#qr', q.resp, 'r'); put('#qx', q.rx, ''); put('#qi', q.ibi, 'i'); put('#qt', [...(q.dat || []), ...(q.dct || [])], '');
        if (i >= 0 && steps[i].wave) renderWave($('#w', el), steps[i].wave, { W: steps[i].wave.slots.length > 60 ? 14 : 20 });
      });
    };
    $('#sc', el).onchange = run;
    run();
  },
};

// ---------- 6. NEW: DMA Ring Bundles, Scatter-Gather & CHUNK_COUNTER ----------
const rings = {
  id: 'hci-rings',
  title: 'DMA ring bundles & chunk counter',
  lede: 'Interactive 3-pointer Command/Response Ring and monotonic CHUNK_COUNTER IBI Data Ring simulator, 20-byte Transfer Descriptors, and Scatter-Gather rules.',
  xrefs: [
    { kind: 'spec', label: 'H4 · DMA Ring Bundles (§6.6)', href: '#h-rings' },
    { kind: 'spec', label: 'H10c · Ring Header Regs (§7.6)', href: '#h-regs-ring' },
    { kind: 'spec', label: 'H11 · Transfer & SG Descriptors (§8.3, §8.7)', href: '#h-data?sec=8.3' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>Up to 8 Ring Bundles &amp; 20-byte Transfer Descriptors ${H12('§6.6, §8.3')}</h2>
    <p>In DMA mode (<code>HC_CONTROL.MODE_SELECTOR = 0</code>), HCI provides 1–8 independent <b>Ring Bundles</b>. Each bundle pairs a <b>Command + Response Ring</b> (1:1 coupled index, size <code>N = 2..255</code>, <b><code>WROC=1</code> mandatory</b>) with an <b>IBI Status Ring + Chunked IBI Data Ring</b> (steered per target by <code>DAT.RING_ID [28:26]</code>; <b>Bundle 0</b> always catches Hot-Joins and unknown targets).</p>
    <table><thead><tr><th>Offset</th><th>Transfer Descriptor Field (≥ 20 B)</th><th>HCI v1.2 DMA &amp; Scatter-Gather Rule</th></tr></thead><tbody>
      ${H.DMA_XFER_LAYOUT.map(([a, b, c]) => `<tr><td class="mono">${a}</td><td class="mono"><b>${b}</b></td><td>${c}</td></tr>`).join('')}
    </tbody></table>
    <div class="callout warn">
      <b>Two classic HCI DMA driver bugs to avoid</b> ${H12('§6.6.2, §7.6.2')}
      <ul>
        <li><b>1 · Check Command Ring full against <code>CR_SW_DEQ_PTR</code>, NEVER <code>CR_DEQ_PTR</code>:</b> <code>((CR_ENQ_PTR + 1) % N) == CR_SW_DEQ_PTR</code> means full (capacity <code>N − 1</code>). If you only checked <code>CR_DEQ_PTR</code>, you would overwrite slots whose responses your ISR hasn't read yet!</li>
        <li><b>2 · <code>RH_OPERATION1 (+0x28)</code> shared-DWORD RMW hazard:</b> <code>CR_ENQ_PTR [7:0]</code>, <code>CR_SW_DEQ_PTR [15:8]</code>, and <code>IBI_DEQ_PTR [23:16]</code> share one 32-bit register — always write all three cached driver pointers together!</li>
      </ul>
    </div>

    <h2>Interactive 3-Pointer CR Ring &amp; Monotonic <code>CHUNK_COUNTER</code> Simulator</h2>
    <div class="grid2">
      <div class="card">
        <b>Coupled Command / Response Ring (<code>RING_SIZE = 6</code>)</b>
        <div class="row">
          <button type="button" class="btn sm" id="crEnq">1 · SW Enqueue Cmd (CR_ENQ_PTR++)</button>
          <button type="button" class="btn sm ghost" id="crHw">2 · HW Execute (CR_DEQ_PTR++)</button>
          <button type="button" class="btn sm ghost" id="crSw">3 · SW Read Resp (CR_SW_DEQ_PTR++)</button>
          <button type="button" class="btn sm ghost" id="crRst">Reset</button>
        </div>
        <div id="crState" class="mono" style="font-size:12px;margin:6px 0"></div>
        <div id="crSlots" class="ring-slots"></div>
      </div>

      <div class="card">
        <b>IBI Status Ring (<code>M=4</code>) &amp; Chunk Pool (<code>8 × 16B</code>, monotonic <code>CHUNK_COUNTER</code>)</b>
        <div class="row">
          <button type="button" class="btn sm" id="ibHw1">HW Post 12B IBI (1 chunk)</button>
          <button type="button" class="btn sm" id="ibHw3">HW Post 38B IBI (3 chunks)</button>
          <button type="button" class="btn sm ghost" id="ibSw">SW Free Next Status (+= CHUNKS)</button>
          <button type="button" class="btn sm ghost" id="ibRst">Reset</button>
        </div>
        <div id="ibState" class="mono" style="font-size:12px;margin:6px 0"></div>
        <div id="ibSlots" class="ring-slots"></div>
      </div>
    </div>`;

    // CR 3-pointer simulator
    const N = 6;
    let enq = 0, deq = 0, swDeq = 0, tidSeq = 1;
    let slots = Array.from({ length: N }, () => ({ state: 'free', label: 'empty' }));
    const inRange = (idx, a, b, mod) => {
      let cur = a;
      while (cur !== b) { if (cur === idx) return true; cur = (cur + 1) % mod; }
      return false;
    };
    const drawCr = (msg = '') => {
      const full = ((enq + 1) % N) === swDeq;
      const idle = enq === deq && deq === swDeq;
      $('#crState', el).innerHTML = `CR_ENQ_PTR=${enq} · CR_DEQ_PTR=${deq} (HW) · CR_SW_DEQ_PTR=${swDeq} · ${full ? '<span class="bad">RING FULL (N−1=5 in flight)</span>' : idle ? '<span class="ok">IDLE</span>' : 'ACTIVE'}${msg ? '<br>' + msg : ''}`;
      $('#crSlots', el).innerHTML = slots.map((s, i) => {
        const pendHw = inRange(i, deq, enq, N);
        const pendSw = inRange(i, swDeq, deq, N);
        const cls = pendHw ? 'busy' : pendSw ? 'done' : '';
        const tags = [
          i === enq ? '<span class="ptr-tag">ENQ</span>' : '',
          i === deq ? '<span class="ptr-tag hw">HW_DEQ</span>' : '',
          i === swDeq ? '<span class="ptr-tag sw">SW_DEQ</span>' : '',
        ].filter(Boolean).join('');
        return `<div class="rslot ${cls}"><b>Slot [${i}]</b><br>${esc(pendHw ? s.label + ' (queued)' : pendSw ? s.label + ' → RESP ready' : 'free')}<div class="ptrs">${tags}</div></div>`;
      }).join('');
    };
    $('#crEnq', el).onclick = () => {
      if (((enq + 1) % N) === swDeq) { drawCr('<span class="bad">Blocked: ((CR_ENQ_PTR+1)%6) == CR_SW_DEQ_PTR — consume responses first!</span>'); return; }
      slots[enq] = { label: `TID#${tidSeq++ & 0xf}` };
      enq = (enq + 1) % N;
      drawCr('Doorbell rung: wrote RH_OPERATION1.CR_ENQ_PTR.');
    };
    $('#crHw', el).onclick = () => {
      if (deq === enq) { drawCr('<span class="muted">No pending commands (CR_DEQ_PTR == CR_ENQ_PTR).</span>'); return; }
      deq = (deq + 1) % N;
      drawCr('HW executed command, wrote Response[idx], advanced CR_DEQ_PTR & raised TRANSFER_COMPLETION_STAT.');
    };
    $('#crSw', el).onclick = () => {
      if (swDeq === deq) { drawCr('<span class="muted">No unread responses (CR_SW_DEQ_PTR == CR_DEQ_PTR).</span>'); return; }
      swDeq = (swDeq + 1) % N;
      drawCr(swDeq !== deq ? 'SW advanced CR_SW_DEQ_PTR; unread responses remain → HW re-asserts IRQ!' : 'SW caught up to CR_DEQ_PTR → slot freed.');
    };
    $('#crRst', el).onclick = () => { enq = 0; deq = 0; swDeq = 0; tidSeq = 1; drawCr('RH_CONTROL.ENABLE 0→1 reset pointers to 0.'); };
    drawCr();

    // IBI Chunk Counter simulator
    const M = 4, C = 8, CBYTES = 16;
    let ibEnq = 0, ibDeq = 0, hwCc = 0, swCc = 0;
    let stRing = Array.from({ length: M }, () => null);
    const drawIb = (msg = '') => {
      const usedChunks = hwCc - swCc;
      const freeChunks = C - usedChunks;
      $('#ibState', el).innerHTML = `IBI_ENQ=${ibEnq} · IBI_DEQ=${ibDeq} · CHUNK_COUNTER(SW)=<b>${swCc}</b> (next chunk = ${swCc % C}) · HW_CC=${hwCc} · Free chunks: <b>${freeChunks}/${C}</b>${msg ? '<br>' + msg : ''}`;
      $('#ibSlots', el).innerHTML = Array.from({ length: C }, (_, ci) => {
        const busy = inRange(ci, swCc % C, hwCc % C, C) || (usedChunks === C);
        return `<div class="rslot ${busy ? 'busy' : ''}"><b>Chunk [${ci}]</b><br>${busy ? 'allocated' : 'free (16B)'}<div class="ptrs">${ci === (swCc % C) ? '<span class="ptr-tag sw">SW_CC%8</span>' : ''}${ci === (hwCc % C) ? '<span class="ptr-tag hw">HW_CC%8</span>' : ''}</div></div>`;
      }).join('');
    };
    const postIbi = (bytes) => {
      const need = Math.ceil(bytes / CBYTES);
      const lastLen = bytes - (need - 1) * CBYTES;
      if (((ibEnq + 1) % M) === ibDeq) { drawIb('<span class="bad">IBI_RING_FULL_STAT: status ring full (M−1=3)!</span>'); return; }
      if ((hwCc - swCc) + need > C) { drawIb(`<span class="bad">IBI_RING_FULL_STAT: need ${need} chunks, only ${C - (hwCc - swCc)} free!</span>`); return; }
      stRing[ibEnq] = { chunks: need, lastLen, bytes, startChunk: hwCc % C };
      ibEnq = (ibEnq + 1) % M;
      hwCc += need;
      drawIb(`HW wrote status (CHUNKS=${need}, DATA_LENGTH=${lastLen} → (${need}-1)×16+${lastLen} = ${bytes}B) starting at chunk ${stRing[(ibEnq + M - 1) % M].startChunk}.`);
    };
    $('#ibHw1', el).onclick = () => postIbi(12);
    $('#ibHw3', el).onclick = () => postIbi(38);
    $('#ibSw', el).onclick = () => {
      if (ibDeq === ibEnq) { drawIb('<span class="muted">No queued IBI statuses.</span>'); return; }
      const st = stRing[ibDeq];
      ibDeq = (ibDeq + 1) % M;
      swCc += st.chunks; // Monotonic addition — NO modulo!
      drawIb(`SW read ${st.bytes}B from ${st.chunks} chunk(s), advanced IBI_DEQ_PTR, and wrote monotonic CHUNK_CONTROL = ${swCc} (no modulo!).`);
    };
    $('#ibRst', el).onclick = () => { ibEnq = 0; ibDeq = 0; hwCc = 0; swCc = 0; drawIb('Reset IBI status & chunk pointers.'); };
    drawIb();
  },
};

// ---------- 7. NEW: HCI v1.2 Autonomous Offloads & Standby / DBR ----------
const v12Features = {
  id: 'hci-v12',
  title: 'HCI v1.2 offloads: Credits, Auto-Cmd, Sched & Standby',
  lede: 'Deep dive into MIPI I3C HCI v1.2 autonomous hardware engines: Target IBI Credit Counting, Auto-Command, IBI Data Abort, Scheduled Commands (HT1–HT3), Standby Controller Mode, and Dead Bus Recovery.',
  xrefs: [
    { kind: 'spec', label: 'H6 · Credits, Auto-Cmd & Abort (§6.9–§6.11)', href: '#h-ibi' },
    { kind: 'spec', label: 'H8 · Scheduled Commands (§6.16)', href: '#h-sched' },
    { kind: 'spec', label: 'H9 · Standby Controller & DBR (§6.17–§6.18)', href: '#h-stby' },
    { kind: 'spec', label: 'H10d · ExtCaps 0x0A–0x12 (§7.7)', href: '#h-regs-ext' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>1. Target IBI Credit Counting (<code>ExtCap 0x0A</code>, HCI v1.2 §6.9.5) ${H12('§6.9.5, §7.7.5')}</h2>
    <p>On high-rate sensor buses, software cannot afford unbounded IBI floods filling memory before the ISR runs. When <code>HC_CAPABILITIES.IBI_CREDIT_COUNT_EN = 1</code> and <code>TARGET_CREDIT_CONFIG.R/S = 1</code>, each DAT entry gets a hardware credit counter (<b><code>DAT.IBI_REJECT</code> is ignored while enabled!</b>):</p>
    <ul>
      <li><b>Credit cost formula:</b> <b><code>1</code> credit</b> for the IBI header + MDB (or no-payload IBI), plus <b><code>1</code> credit per <code>K = 2<sup>(CREDIT_BYTE_COUNT + 1)</sup></code> bytes</b> of extra IBI payload + Auto-Command read bytes (trailing partial block costs 1).</li>
      <li><b>Automatic CCC management:</b> Incrementing credits from <code>0 → &gt;0</code> causes hardware to <b>auto-send direct <code>ENEC (ENINT)</code></b>! Hitting <code>0</code> credits (either via <code>CREDIT_DECR</code> or during an IBI) causes hardware to <b>auto-send direct <code>DISEC (DISINT)</code></b> (and if <code>TERM_READ_ZERO_CREDIT = 1</code>, abort the read immediately with <code>ERROR = 1</code>).</li>
      <li><b>Top-priority ack report:</b> Every write to <code>TARGET_CREDIT_i</code> posts a <code>STATUS_TYPE = 001 (CREDIT_ACK)</code> IBI Status Descriptor (<code>LAST_STATUS = 0</code> always, <code>IBI_STS = 0</code> updated + 1 DWORD new count, or <code>IBI_STS = 1</code> dropped if an update was already pending).</li>
    </ul>

    <div class="card">
      <b>Interactive HCI v1.2 IBI Credit Cost &amp; Auto-ENEC/DISEC Calculator</b>
      <div class="row">
        <div><label>Current credits</label><input id="crCur" class="mono" size="5" value="3"></div>
        <div><label>CREDIT_BYTE_COUNT (1..9)</label><select id="crK">
          ${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${n === 2 ? 'selected' : ''}>${n} → K = ${2 ** (n + 1)} bytes/credit</option>`).join('')}
        </select></div>
        <div><label>IBI extra bytes (after MDB)</label><input id="crExt" class="mono" size="5" value="10"></div>
        <div><label>Auto-Cmd read bytes</label><input id="crAuto" class="mono" size="5" value="16"></div>
        <div><label><input type="checkbox" id="crTerm" checked> TERM_READ_ZERO_CREDIT</label></div>
      </div>
      <div id="crOut" class="fieldinfo"></div>
    </div>

    <h2>2. Auto-Command Pending-Read Offload &amp; IBI Data Abort ${H12('§6.9.4, §6.11')}</h2>
    <div class="grid2">
      <div class="card">
        <b>Auto-Command (<code>DAT</code> DWORD1 + <code>AUTOCMD_DATA_RPT</code>)</b>
        <p>When a target raises an IBI with MDB (e.g. MCTP Pending Read Notification <code>0xAE</code>) and <code>(MDB &amp; AUTOCMD_MASK) == AUTOCMD_VALUE</code>, the controller <b>immediately chains <code>Sr + DA/R</code></b> (or an HDR read command) in the <i>same</i> bus frame before any queued command can intervene!</p>
        <p>New in v1.2: <code>HC_CONTROL.AUTOCMD_DATA_RPT</code> selects <b><code>0</code> Coalesced</b> (appended to <code>REGULAR_IBI</code>) vs <b><code>1</code> Separated</b> (distinct <code>STATUS_TYPE = 100 AUTOCMD_READ</code> status).</p>
      </div>
      <div class="card">
        <b>IBI Data Abort (<code>IBI_DATA_ABORT_CTRL @0x5C</code>)</b>
        <p>To cut short a runaway IBI or Auto-Command read already in progress: enable <code>IBI_DATA_ABORT_MON [31] = 1</code>, then after inspecting the first chunk/segment write <code>MATCH_IBI_ID = {DA, 1'b1}</code>, <code>MATCH_STATUS_TYPE</code> (<code>000</code> or <code>100</code>), and <code>AFTER_N_CHUNKS</code> (<code>0..3</code>). Hardware aborts at the next byte boundary and posts a final status with <code>LAST_STATUS = 1</code>.</p>
      </div>
    </div>

    <h2>3. Scheduled Commands across a 32-Tick Horizon (<code>ExtCaps 0x0D / 0x0E / 0x0F</code>) ${H12('§6.16')}</h2>
    <table>
      <tr><th>Handler</th><th>ExtCap</th><th>Architecture &amp; completion delivery</th></tr>
      <tr><td><b>HT1 · Simple Table</b></td><td class="mono">0x0D</td><td>Up to 16 single 64-bit commands in MMIO registers, gated by a 32-bit <code>SCHEDULE_MASK</code> and <code>N_TICKS</code> divider. Highest priority (entry 0..15). Posts <code>STATUS_TYPE = 010 SCHEDULED_CMD</code> (<code>IBI_ID = {4'b0000, entry_idx}</code>).</td></tr>
      <tr><td><b>HT2 · Command Sequence</b></td><td class="mono">0x0E</td><td>2–8 command sequence iterated automatically across up to 16 targets in <code>TARGET_MASK</code> (substituting <code>DEV_INDEX=1</code> per target; <code>CMD_ATTR=7</code> terminates sequence).</td></tr>
      <tr><td><b>HT3 · DMA Schedule Buffer</b></td><td class="mono">0x0F</td><td>Fetches ≤ 255 Transfer Descriptors from host RAM. With <b><code>RESPONSE_STEERING = 1</code></b>, DMAs read payloads directly into each TD's buffer without touching the IBI ring and latches <code>EXECUTED = 1</code> (W1C)!</td></tr>
    </table>
    <p class="muted">Scheduled commands never interrupt an ongoing IBI or open <code>TOC=0</code> sequence. If tick <i>t+1</i> arrives before tick <i>t</i> completes, tick <i>t+1</i> is skipped and latches <code>INTR_STATUS.SCHED_CMD_MISSED_TICK_STAT [14]</code>.</p>

    <h2>4. Standby Controller Mode (<code>ExtCap 0x12</code>) &amp; Dead Bus Recovery (<code>ExtCap 0x0B</code>) ${H12('§6.17–§6.18')}</h2>
    <div class="grid2">
      <div class="card">
        <b>Standby Controller Lifecycle (Secondary Role)</b>
        <ul>
          <li><b>Boot as Standby:</b> while <code>BUS_ENABLE=0</code>, set <code>ACR_FSM_OP_SELECT=0</code>, write <code>STBY_CR_ENABLE_INIT = 10</code> (or <code>11</code> to emit Hot-Join), then set <code>BUS_ENABLE=1</code>.</li>
          <li><b>Autonomous CCCs &amp; DEFTGTS capture:</b> hardware answers <code>GETCAPS</code>, <code>GETSTATUS(PRECR 0x91)</code>, and <code>ENEC/DISEC</code> autonomously. Incoming <code>DEFTGTS</code> / <code>DEFGRPA</code> auto-assert <code>HANDOFF_DELAY_NACK = 1</code> (blocking premature handoff) and stream into the IBI port/ring as <b><code>STATUS_TYPE = 111 STBY_CR_BCAST_CCC</code></b>!</li>
          <li><b>Active ↔ Standby Handoff:</b> Active controller sets <code>ACR_FSM_OP_SELECT=0</code> and issues <code>MIPI_CMD = 0x7</code> (<code>GETACCCR</code> + 100 µs CE3 watchdog). Standby accepts when <code>ACR_FSM_OP_SELECT=1</code> &amp; <code>HANDOFF_DELAY_NACK=0</code>.</li>
        </ul>
      </div>
      <div class="card">
        <b>Dead Bus Recovery (<code>DBR_ENGAGE</code> + <code>MIPI_CMD = 0xD</code>)</b>
        <ul>
          <li>Write <code>DBR_ENGAGE (+0x04)</code> with <code>DBR_ASX_TIMING = 3</code> (50 ms ENTAS3 limit), <code>DBR_MODE</code>, and mandatory safety key <b><code>DBR_VERIF_KEY = 0xD</code></b>.</li>
          <li>Enqueue Internal Control <code>MIPI_CMD = 0xD</code>: pulls <code>SDA</code> low and monitors <code>SCL</code> for 50 ms.</li>
          <li>If no Active Controller clocks <code>SCL</code> within 50 ms, hardware pulls <code>SCL</code> low, claims ownership (<code>PRESENT_STATE.AC_CURRENT_OWN = 1</code>), and returns <code>0x0 SUCCESS</code>. If a live controller responds and <code>TRY_STANDBY = 1</code>, joins cleanly as Standby (<code>0xC SECONDARY_ROLE</code>)!</li>
        </ul>
      </div>
    </div>`;

    const calcCr = () => {
      const cur = Math.max(0, parseNum($('#crCur', el).value) || 0);
      const cbc = Number($('#crK', el).value);
      const K = 2 ** (cbc + 1);
      const ext = Math.max(0, parseNum($('#crExt', el).value) || 0);
      const auto = Math.max(0, parseNum($('#crAuto', el).value) || 0);
      const term = $('#crTerm', el).checked;
      const totalExtra = ext + auto;
      const cost = 1 + Math.ceil(totalExtra / K);
      let msg;
      if (cur === 0) {
        msg = `<span class="bad"><b>0 credits available → Controller NACKs IBI and immediately sends direct DISEC (DISINT)!</b></span> (Write <code>TARGET_CREDIT_i</code> with <code>CREDIT_INCR=1</code> to replenish and auto-send <code>ENEC ENINT</code>.)`;
      } else if (cur > cost) {
        msg = `<span class="ok"><b>Accepted ✓</b> — Cost = <code>1 (MDB) + ceil((${ext}+${auto}) / ${K}) = ${cost} credits</code>. Remaining credits = <b>${cur - cost}</b> (target stays enabled).</span>`;
      } else if (cur === cost) {
        msg = `<span class="warnc"><b>Accepted, hits 0 at end</b> — Consumes all <b>${cost}</b> credits; controller finishes payload cleanly then <b>auto-sends direct DISEC (DISINT)</b>!</span>`;
      } else {
        const maxBytes = (cur - 1) * K;
        msg = term
          ? `<span class="bad"><b>Truncated mid-read!</b> — Needs ${cost} credits for 1+${totalExtra}B, only ${cur} available. With <code>TERM_READ_ZERO_CREDIT=1</code>, controller aborts after MDB + ${maxBytes}B, sets <b><code>ERROR=1</code></b> on final IBI status, and auto-sends <code>DISEC (DISINT)</code>.</span>`
          : `<span class="warnc"><b>Overdraft allowed (<code>TERM_READ_ZERO_CREDIT=0</code>)</b> — Needs ${cost} credits, had ${cur}: controller finishes full read anyway (driver buffer must fit MRL!), clamps credits to 0, and auto-sends <code>DISEC (DISINT)</code>.</span>`;
      }
      $('#crOut', el).innerHTML = msg;
    };
    el.querySelectorAll('input,select').forEach((x) => { x.oninput = calcCr; });
    calcCr();
  },
};

// ---------- 8. HCI v1.2 Controller RTL & Labs 08–12 ----------
const rtlLabs = {
  id: 'hci-rtl',
  title: 'HCI v1.2 controller RTL & Labs 08–12',
  lede: 'A complete MIPI I3C HCI v1.2 APB4 PIO host controller in SystemVerilog wrapping i3c_ctrl.sv, verified by 23 system tests and five graded labs.',
  xrefs: [
    { kind: 'spec', label: 'H3 · PIO Mode (§6.5)', href: '#h-pio' },
    { kind: 'spec', label: 'H12 · AMBA APB4 Mailbox Rules (§9.2.3)', href: '#h-sys' },
    { kind: 'rtl', label: 'Non-HCI Core (i3c_ctrl.sv)', href: '#rtl-arch' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>Architecture of <code>rtl/i3c_hci*.sv</code> ${RTLB('23 HCI system tests + unit suites')}</h2>
    <div class="blocks" style="grid-template-columns: 1fr 28px 1fr 28px 1fr 28px 1fr; align-items:center">
      <div class="blk"><b><code>i3c_hci.sv</code></b>APB4 MMIO, full-DWORD PIO ports, DAT[16], DCT[8], 2× <code>i3c_hci_intr</code>, ExtCap <code>0xC0</code></div>
      <div class="arrow">→</div>
      <div class="blk p"><b><code>i3c_hci_exec.sv</code></b>Start thresholds, TX/RX byte-lane mux, ENTDAA/SETDASA loop, WROC, halt/RESUME/abort, TOC chains</div>
      <div class="arrow">→</div>
      <div class="blk"><b><code>i3c_ctrl.sv</code></b>The exact non-HCI SDR controller from Labs 01–07 (+ <code>cmd_daa_max</code>, abort, IBI truncation)</div>
      <div class="arrow">→</div>
      <div class="blk t"><b>4 Async Targets</b><code>tb_hci_top.sv</code> + pin-level contention/parity monitor</div>
    </div>
    <p>Supporting blocks: <code>i3c_hci_cmd_dec.sv</code> (combinational descriptor decoder), <code>i3c_hci_intr.sv</code> (4-register sticky/level interrupt bank), <code>i3c_hci_ibi.sv</code> (payload staging, <code>IBI_DATA_SEGMENT_SIZE</code> slicing, policy NACK + auto-DISEC), and <code>i3c_hci_fifo.sv</code>.</p>

    <h2>Implemented HCI v1.2 register map</h2>
    <table>
      <tr><th class="mono">Offset</th><th>Section &amp; capabilities implemented in <code>rtl/i3c_hci.sv</code></th></tr>
      <tr><td class="mono">0x000</td><td>Base: <code>HCI_VERSION = 0x120</code>, <code>HC_CONTROL</code> (PIO fixed), <code>HC_CAPABILITIES = 0x400</code> (<code>CMD_CCC_DEFBYTE</code>), <code>RESET_CONTROL</code>, <code>PRESENT_STATE</code>, <code>INTR_*</code>, section offsets, <code>INT_CTRL_CMDS_EN = 0x35</code> (<code>MIPI_CMD</code> 0, 2, 4, 5), <code>IBI_NOTIFY_CTRL</code>.</td></tr>
      <tr><td class="mono">0x080</td><td>PIO Section: 4 full-DWORD mailbox ports (<code>PSTRB != 4'b1111</code> or overflow/underflow returns APB4 <code>PSLVERR</code>!), thresholds, <code>QUEUE_SIZE</code> (8 cmds, 64-DW TX/RX/IBI), <code>PIO_INTR_*</code>, <code>PIO_CONTROL</code>.</td></tr>
      <tr><td class="mono">0x100</td><td>Device Address Table (DAT): 16 × 8-byte entries mapped in MMIO registers.</td></tr>
      <tr><td class="mono">0x200</td><td>Device Characteristics Table (DCT): 8 × 16-byte read-only entries indexed by <code>DCT_SECTION_OFFSET.TABLE_INDEX</code>.</td></tr>
      <tr><td class="mono">0x300</td><td>Extended Capabilities: Vendor Cap <code>0xC0</code> (<code>CAP_LENGTH=4</code>, programmable bus timing) → End Marker <code>0x00 @0x310</code>.</td></tr>
    </table>

    <h2>Six key HCI v1.2 hardware design decisions</h2>
    <table>
      <tr><th>Hardware mechanism</th><th>Why HCI v1.2 requires it</th></tr>
      <tr><td><b>ENTDAA stops at <code>DEV_COUNT</code> by reading the next 64-bit ID then <code>STOP</code></b></td><td>Once an unaddressed target ACKs <code>7E/R</code>, it drives <code>PID[47]</code> open-drain; clocking all 64 bits then issuing <code>STOP</code> exits DAA cleanly and sets Response <code>DATA_LENGTH = 1</code> ("more devices remain", HCI §8.4.1.1).</td></tr>
      <tr><td><b>Reads wait for full RX capacity; writes start on <code>TX_START_THLD</code></b></td><td>Read mid-byte clock stalls risk read overrun if software lags; SDR write stalls at T-bit are legal (F009).</td></tr>
      <tr><td><b>Error Halt leaves TX/RX FIFOs for driver <code>RESET_CONTROL</code> flush</b></td><td>Matches Linux <code>mipi-i3c-hci</code>: hardware never guesses which residual TX DWORDs belonged to the faulted command.</td></tr>
      <tr><td><b>IBI payload buffered before status descriptor is posted</b></td><td>Status carries final segment <code>DATA_LENGTH</code> and <code>ERROR</code>/<code>LAST_STATUS</code> flags (§6.9.1).</td></tr>
      <tr><td><b>Policy NACK auto-emits DISEC; queue-full NACK does not</b></td><td><code>IBI_REJECT</code> / <code>HOT_JOIN_CTRL=1</code> mean "reject and silence permanently"; buffer-full means "retry once drained".</td></tr>
      <tr><td><b>Invalid descriptor inside open <code>TOC=0</code> chain emits Exit + STOP</b></td><td>Releases the held bus safely and raises <code>INTR_STATUS.HC_SEQ_CANCEL_STAT</code> (§6.12).</td></tr>
    </table>

    <h2>Hands-on HCI v1.2 Labs 08–12</h2>
    <table>
      <tr><th>Lab</th><th>Directory &amp; Module</th><th>What you build &amp; how it is graded</th></tr>
      <tr><td class="mono">08</td><td class="mono">labs/08_hci_cmd_decoder</td><td>Decode all <code>CMD_ATTR</code> formats, extract fields, flag <code>NOT_SUPPORTED (0xA)</code> (3,000+ vectors in <code>test_unit_08.py</code> + 23 system tests).</td></tr>
      <tr><td class="mono">09</td><td class="mono">labs/09_hci_interrupts</td><td>4-register HCI interrupt bank: sticky W1C vs live level bits, hardware-event-wins-over-W1C, <code>INTR_FORCE</code> (<code>test_unit_09.py</code>).</td></tr>
      <tr><td class="mono">10</td><td class="mono">labs/10_hci_address_assignment</td><td>DAT slot walk, DCT writes &amp; <code>TABLE_INDEX</code> wrap, 1-at-a-time ENTDAA <code>DATA_LENGTH=1</code>, SETDASA failed-slot math.</td></tr>
      <tr><td class="mono">11</td><td class="mono">labs/11_hci_transfers</td><td>Start thresholds, little-endian TX/RX byte-lane mux/packer, WROC responses, error halt / RESUME / abort / TOC chains.</td></tr>
      <tr><td class="mono">12</td><td class="mono">labs/12_hci_ibi_status</td><td>IBI payload staging, multi-segment <code>LAST_STATUS</code> slicing, <code>IBI_NOTIFY_CTRL</code>, policy auto-DISEC (0–64B × 7 segment sizes in <code>test_unit_12.py</code>).</td></tr>
    </table>
    <pre><code>make hci              # Run all 23 HCI v1.2 system tests (Linux-style Python PIO driver -> APB4 -> i3c_hci)
make lab N=10         # Grade your implementation of Lab 10
cd tb/hci &amp;&amp; make TESTCASE=test_abort_tx_stall DUMP=1   # Inspect VCD waveforms for a single test</code></pre>`;
  },
};

// ---------- 9. HCI vs Non-HCI Architecture Trade-Offs ----------
const compare = {
  id: 'compare',
  title: 'HCI v1.2 vs Non-HCI trade-offs',
  lede: 'When to deploy a custom lightweight non-HCI controller vs a full MIPI I3C HCI v1.2 host controller, and how to migrate between them.',
  xrefs: [
    { kind: 'spec', label: 'H1 · Scope of HCI v1.2', href: '#h-overview' },
    { kind: 'rtl', label: 'Shared i3c_ctrl.sv Core', href: '#rtl-arch' },
  ],
  render(el) {
    el.innerHTML = `
    <table>
      <tr><th>Dimension</th><th>Non-HCI Custom Controller</th><th>MIPI I3C HCI v1.2 Controller</th></tr>
      <tr><td><b>OS driver ecosystem</b></td><td>Requires a custom vendor driver per IP (<code>dw-i3c-master</code>, <code>cdns</code>, <code>svc</code>)</td><td>Zero custom OS driver: standard <code>mipi-i3c-hci</code> works out-of-the-box ${V()}</td></tr>
      <tr><td><b>Target addressing</b></td><td>Raw 7-bit address written per transfer</td><td><code>DEV_INDEX</code> into 64-bit DAT (isolates bus addresses &amp; stores retry/IBI/Auto-Cmd policy)</td></tr>
      <tr><td><b>Command framing</b></td><td>Ad-hoc control registers</td><td>5 TCRI 64-bit descriptors + atomic <code>TOC=0</code> chaining + <code>MIPI_CMD</code> recovery ops</td></tr>
      <tr><td><b>Discovery (DAA)</b></td><td>Firmware-assisted per round or vendor FSM</td><td>Single Address Assignment descriptor populates DCT + reports remaining devices</td></tr>
      <tr><td><b>IBI &amp; Pending-Read</b></td><td>Small IRQ + RX FIFO</td><td>Chunked DMA rings + <code>CHUNK_COUNTER</code>, 16B <code>C_REF/C_C2</code> timestamps, <b>Credit Counting</b>, <b>Auto-Command</b>, <b>IBI Data Abort</b></td></tr>
      <tr><td><b>Periodic sensor polling</b></td><td>CPU timer interrupts</td><td>Autonomous 32-tick <b>Scheduled Commands (HT1/HT2/HT3)</b> with direct DMA buffer steering</td></tr>
      <tr><td><b>Multi-controller / crash</b></td><td>Custom target + master glue</td><td>Standardized <b>Standby Controller (ExtCap 0x12)</b> + 50 ms <b>Dead Bus Recovery (0x0B)</b></td></tr>
      <tr><td><b>Gate count &amp; sweet spot</b></td><td>Minimal (~2–5 k gates) — ideal for MCUs, BMC sidebands, and I3C Targets</td><td>Moderate to rich — ideal for application SoCs, servers, PCs, and sensor hubs</td></tr>
    </table>

    <h2>Upgrading a Non-HCI controller to MIPI I3C HCI v1.2</h2>
    <ol>
      <li><b>Keep your verified physical/link layer unchanged:</b> reuse the bit engine (<code>i3c_ctrl_biteng</code>) and SDR/HDR frame sequencer (<code>i3c_ctrl</code>).</li>
      <li><b>Insert the TCRI descriptor decoder &amp; executor:</b> map <code>DEV_INDEX → DAT[idx]</code>, enforce start thresholds, and pack/unpack little-endian payload DWORDs.</li>
      <li><b>Start with PIO + MMIO DAT/DCT + mandatory <code>MIPI_CMD 0x4/0x5</code>:</b> brings up cleanly against Linux <code>mipi-i3c-hci</code> in PIO mode (exactly as <code>rtl/i3c_hci.sv</code> does).</li>
      <li><b>Layer DMA Ring Bundles &amp; v1.2 Extended Capabilities modularly:</b> add <code>RING_HEADERS_SECTION_OFFSET</code>, Credit Counters (<code>0x0A</code>), Scheduled Commands (<code>0x0D–0x0F</code>), or Standby Mode (<code>0x12</code>) without touching the wire engine.</li>
    </ol>`;
  },
};

export const HCI = [arch, regs, desc, tables, flow, rings, v12Features, rtlLabs, compare];
