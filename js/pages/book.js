// Textbook chapters (Markdown in app/book/) and the interactive spec-coverage map.
// Follows the exact section structure of MIPI I3C Basic v1.2 (328 sections) and
// MIPI I3C HCI v1.2 (307 sections).
import { renderMarkdown, slug } from '../lib/md.js';
import { OUTLINE } from '../lib/outline.js';
import { $, esc } from '../lib/ui.js';

const CH = (id, spec, title, file, prefixes, lede, xrefs = []) => ({ id, spec, title, file, prefixes, lede, xrefs });

export const CHAPTERS = [
  CH('b-front', 'basic', 'B0 · Preface, structure, terms', 'basic/b0-front.md', ['1', '2'],
    'What I3C Basic v1.2 covers, normative keywords, and terminology.',
    [{ kind: 'tool', label: 'Interactive Start Guide', href: '#intro' }]),
  CH('b-overview', 'basic', 'B1 · Technical overview & device roles', 'basic/b1-overview.md', ['3', '4', '4.1', '4.2', '4.3'],
    'The SDR/HDR frame model, Controller and Target roles, and mandatory baseline requirements.',
    [{ kind: 'tool', label: 'Bus & Roles Workbench', href: '#bus' }]),
  CH('b-config', 'basic', 'B2 · Bus configuration, BCR / DCR / LVR', 'basic/b2-bus-configuration.md', ['4.3.1'],
    'Role responsibilities, allowed I2C features, Legacy I2C Categories 0–2, and BCR/DCR/LVR registers.',
    [{ kind: 'tool', label: 'BCR / LVR Decoders', href: '#addressing' }]),
  CH('b-comm', 'basic', 'B3 · Bus communication (SDR)', 'basic/b3-bus-communication.md', ['4.3.2'],
    'Address headers, arbitration, 7E A6 acceleration, restricted addresses, T-bits, and overlap SDA handoffs.',
    [{ kind: 'tool', label: 'SDR Frame Builder', href: '#sdr' }, { kind: 'tool', label: '128-Address Map', href: '#addressing' }, { kind: 'rtl', label: 'Lab 04 Bit Engine', href: '#rtl-engine' }]),
  CH('b-cond', 'basic', 'B4 · Bus conditions & activity states', 'basic/b4-bus-conditions.md', ['4.3.3'],
    'Switchable pull-ups and high-keepers, Bus Free / Available / Idle timers, and ENTAS0–3.',
    [{ kind: 'tool', label: 'Conditions & Timing', href: '#conditions' }, { kind: 'rtl', label: 'Lab 03 i3c_cond_det.sv', href: '#rtl-target' }]),
  CH('b-daa', 'basic', 'B5 · Bus initialization & DAA', 'basic/b5-daa.md', ['4.3.4'],
    '48-bit Provisioned ID, initialization sequence, bit-by-bit ENTDAA, PID collisions, and Group Addressing.',
    [{ kind: 'tool', label: 'ENTDAA Simulator', href: '#daa' }, { kind: 'rtl', label: 'Lab 05 i3c_od_arb.sv', href: '#rtl-target' }]),
  CH('b-hj', 'basic', 'B6 · Hot-Join', 'basic/b6-hot-join.md', ['4.3.5'],
    'Joining a live bus safely: standard (Bus Idle) vs passive eligibility, 7\'h02/W requests, ENEC/DISEC gating, failsafe pads.',
    [{ kind: 'tool', label: 'Hot-Join & IBI Simulator', href: '#ibi' }, { kind: 'rtl', label: 'Lab 07 Target Requests', href: '#rtl-target' }]),
  CH('b-ibi', 'basic', 'B7 · In-Band Interrupts & controller requests', 'basic/b7-ibi.md', ['4.3.6'],
    'Address-based IBI priority, ACK/NACK/DISEC responses, Mandatory Data Byte groups, Pending Read Notification, and CRRs.',
    [{ kind: 'tool', label: 'IBI & MDB Simulator', href: '#ibi' }]),
  CH('b-ccc1', 'basic', 'B8 · CCC formats & framing', 'basic/b8-ccc-framing.md', ['4.3.7', '4.3.7.1', '4.3.7.2', '4.3.7.4'],
    'Broadcast (0x00–0x7F) vs Direct (0x80–0xFE) grammar, Defining Bytes, single-retry GET model, and group-address multicast rules.',
    [{ kind: 'tool', label: 'CCC Catalog & Waveforms', href: '#ccc' }]),
  CH('b-ccc2', 'basic', 'B9 · CCC definitions', 'basic/b9-ccc-definitions.md', ['4.3.7.3'],
    'Every I3C Basic v1.2 CCC code, support tier, payload layout, Defining Bytes, and behavioral edge cases from ENEC to SETBUSCON.',
    [{ kind: 'tool', label: 'Interactive CCC Explorer', href: '#ccc' }, { kind: 'rtl', label: 'Lab 06 i3c_tgt_ccc.sv', href: '#rtl-target' }]),
  CH('b-err', 'basic', 'B10 · SDR error detection & recovery', 'basic/b10-errors.md', ['4.3.8'],
    'Target errors TE0–TE6 and DBR, controller errors CE0–CE3, 60 µs idle recovery, and the non-responsive target escalation ladder.',
    [{ kind: 'tool', label: 'Errors & Recovery Explorer', href: '#errors' }]),
  CH('b-rst', 'basic', 'B11 · Target reset', 'basic/b11-target-reset.md', ['4.3.9'],
    'In-band reset without extra pins: RSTACT configuration, the 14-transition Target Reset Pattern, same-frame rule, and 2-strike escalation.',
    [{ kind: 'tool', label: 'Target Reset Waveform', href: '#errors' }]),
  CH('b-hdrtol', 'basic', 'B12 · HDR pattern tolerance', 'basic/b12-hdr-tolerance.md', ['4.3.10'],
    'What even SDR-only targets must implement: recognizing ENTHDRx, ignoring HDR traffic, and the 4-fall HDR Exit Pattern detector.',
    [{ kind: 'tool', label: 'HDR Exit & Modes', href: '#hdr' }, { kind: 'rtl', label: 'Lab 03 Pattern Detector', href: '#rtl-target' }]),
  CH('b-elec', 'basic', 'B13 · Electrical & timing', 'basic/b13-electrical-timing.md', ['4.3.11'],
    'Push-pull and open-drain DC specs, pull-up sizing, 50 pF load limit, legacy I2C spike-filter constraints, tSCO, and SDR/HDR timing tables.',
    [{ kind: 'tool', label: 'Pull-Up Calculator', href: '#bus' }, { kind: 'tool', label: 'Read-Margin Calculator', href: '#conditions' }]),
  CH('b-values', 'basic', 'B14 · Assigned values (DCR, GETCAPS, MDB)', 'basic/b14-assigned-values.md', ['5'],
    'Normative MIPI code tables: DCR registry, SETBUSCON version encoding, CCC Defining Bytes, GETCAP1–4 bits, and IBI MDB groups.',
    [{ kind: 'tool', label: 'GETCAPS & BCR Decoders', href: '#addressing' }, { kind: 'tool', label: 'MDB Decoder', href: '#ibi' }]),
  CH('b-hdr', 'basic', 'B15 · HDR modes: common rules', 'basic/b15-hdr-common.md', ['6', '6.1'],
    'Optional-feature framework (F001–F010), the 2-fall HDR Restart Pattern, Indicator/Selector CCC modality inside HDR, and C9 entry.',
    [{ kind: 'tool', label: 'HDR Simulator', href: '#hdr' }]),
  CH('b-ddr', 'basic', 'B16 · HDR-DDR', 'basic/b16-hdr-ddr.md', ['6.2'],
    'Dual-edge 20-bit words, context-dependent preambles, interleaved parity, PRE0 open-drain flow control, ENDXFER, and CRC-5.',
    [{ kind: 'tool', label: 'HDR-DDR & CRC-5 Builder', href: '#hdr' }]),
  CH('b-bt', 'basic', 'B17 · HDR ternary & HDR-BT', 'basic/b17-hdr-bt.md', ['6.3', '6.4'],
    'Byte-stream Bulk Transport (ENTHDR3): LSB-first 1/2/4-lane bit packing, 7B headers, 33B data blocks, CRC-16/32, target-driven SCL.',
    [{ kind: 'tool', label: 'HDR-BT CRC-16/32 Tool', href: '#hdr' }]),
  CH('b-sec', 'basic', 'B18 · Secondary controller & handoff', 'basic/b18-secondary-controller.md', ['6.5'],
    'Controller Role Requests, handoff preparation (DISEC, MLANE, ENTASx, DEFTGTS/PRECR), GETACCCR, 7-step overlap handoff, and CE3.',
    [{ kind: 'tool', label: 'Role Handoff Guide', href: '#ibi' }, { kind: 'tool', label: 'HCI Standby Mode', href: '#hci-v12' }]),
  CH('b-tc', 'basic', 'B19 · Timing control', 'basic/b19-timing-control.md', ['6.6'],
    'Async Mode 0 event timestamping: T_C1 and T_C2 calibration counters across the IBI MDB window, clock-ratio math, SETXTIME/GETXTIME.',
    [{ kind: 'tool', label: 'Async Mode 0 Calculator', href: '#ibi' }]),
  CH('b-ml', 'basic', 'B20 · Multi-lane', 'basic/b20-multi-lane.md', ['6.7'],
    'Scaling HDR-BT across SDA[3:0]: Coding 0 compatible vs Coding 3/7 alternate sticky states, group configs, and MLANE sub-commands.',
    [{ kind: 'tool', label: 'HDR-BT & Multi-Lane', href: '#hdr' }]),
  CH('b-misc', 'basic', 'B21 · Monitoring, D2D, clock stalling, alt. electrical', 'basic/b21-misc-features.md', ['6.8', '6.9', '6.10', '6.11'],
    'F007/F008 placeholders, F009 SDR controller clock stalling at four legal SCL-low points, and F010 1.0 V / 100 pF profile for DDR5 SPD.',
    [{ kind: 'tool', label: 'F010 Pull-Up Preset', href: '#bus' }, { kind: 'tool', label: 'F009 Clock Stalling', href: '#conditions' }]),
  CH('b-annex', 'basic', 'B22 · Annexes (transfer examples, error tables, waveforms)', 'basic/b22-annexes.md', ['A', 'B', 'C', 'D', 'E', 'F'],
    'v1.1.1-to-v1.2 delta, datasheet templates, frame quick-reference, per-position SDR error map, controller FSMs, and Annex F.4 erratum.',
    [{ kind: 'rtl', label: 'Verified RTL Architecture', href: '#rtl-arch' }]),

  CH('h-overview', 'hci', 'H1 · HCI overview & architecture', 'hci/h1-overview.md', ['1', '2', '3', '4', '5'],
    'What MIPI I3C HCI v1.2 standardizes above TCRI, terminology, PIO vs DMA architectures, and implementation limits.',
    [{ kind: 'tool', label: 'HCI Architecture Lesson', href: '#hci-arch' }]),
  CH('h-mgmt', 'hci', 'H2 · Controller & device management', 'hci/h2-management.md', ['6', '6.1', '6.2', '6.3', '6.4'],
    'Initialization, reset and power lifecycles, 64-bit DMA and Scatter-Gather memory access, DAT/DCT tracking, DAA, and groups.',
    [{ kind: 'tool', label: 'DAT / DCT Builder', href: '#hci-tables' }]),
  CH('h-pio', 'hci', 'H3 · PIO queues', 'hci/h3-pio.md', ['6.5'],
    'The four 32-bit full-DWORD mailbox ports, queue and buffer sizing, enable/run FSM, start/IRQ thresholds, PIO abort and resume.',
    [{ kind: 'tool', label: 'PIO Queue Simulator', href: '#hci-flow' }, { kind: 'rtl', label: 'PIO RTL & Labs 08–12', href: '#hci-rtl' }]),
  CH('h-rings', 'hci', 'H4 · DMA ring bundles', 'hci/h4-rings.md', ['6.6'],
    'Up to eight Ring Bundles, 3-pointer command/response rings, chunked IBI rings with monotonic CHUNK_COUNTER, locking, and abort.',
    [{ kind: 'tool', label: 'DMA Ring & Chunk Simulator', href: '#hci-rings' }]),
  CH('h-xfer', 'hci', 'H5 · Transfers', 'hci/h5-transfers.md', ['6.7', '6.8'],
    'TCRI command framing, PIO and DMA transfer flows, payload-only byte ordering, global abort, short reads (SRE), and ENDXFER.',
    [{ kind: 'tool', label: 'Descriptor Builder', href: '#hci-desc' }]),
  CH('h-ibi', 'hci', 'H6 · IBI, CCC framing, auto-command, requests', 'hci/h6-ibi-ccc-autocmd.md', ['6.9', '6.10', '6.11', '6.12'],
    'PIO/DMA IBI delivery, C_REF/C_C2 timestamps, IBI data abort, per-target IBI credit counting, Auto-Command reads, and TOC sequences.',
    [{ kind: 'tool', label: 'Credits & Auto-Cmd Workbench', href: '#hci-v12' }]),
  CH('h-err', 'hci', 'H7 · Errors, interrupts, reset & recovery', 'hci/h7-errors-reset.md', ['6.13', '6.14', '6.15'],
    'ERR_STATUS halt/resume, sequence stalls/timeouts, 4-register interrupt model, atomic RSTACT critical sections, and stuck-SDA/CE2 recovery.',
    [{ kind: 'tool', label: 'PIO Halt Simulator', href: '#hci-flow' }, { kind: 'rtl', label: 'Lab 09 Interrupts', href: '#hci-rtl' }]),
  CH('h-sched', 'hci', 'H8 · Scheduled commands', 'hci/h8-scheduled.md', ['6.16'],
    'Autonomous periodic polling across a 32-tick horizon: Simple Table (HT1), Command Sequence (HT2), and DMA Schedule Buffer (HT3).',
    [{ kind: 'tool', label: 'HCI v1.2 Offloads', href: '#hci-v12' }]),
  CH('h-stby', 'hci', 'H9 · Standby controller mode & dead bus recovery', 'hci/h9-standby-dbr.md', ['6.17', '6.18'],
    'Secondary controller role FSM, active/standby handoff with GETACCCR and 100 µs CE3 monitor, DEFTGTS capture, and 50 ms DBR.',
    [{ kind: 'tool', label: 'Standby & DBR Guide', href: '#hci-v12' }]),
  CH('h-regs', 'hci', 'H10 · Register interface: map & core registers', 'hci/h10a-registers-core.md', ['7'],
    'MMIO access conventions, dynamic section offsets, and bit-exact definitions of fixed registers at BASE + 0x00–0x68.',
    [{ kind: 'tool', label: 'Interactive Register Explorer', href: '#hci-regs' }]),
  CH('h-regs-pio', 'hci', 'H10b · PIO mode registers', 'hci/h10b-registers-pio.md', ['7.5'],
    'Field-level reference for the PIO mailbox ports, queue and 2^(N+1) data thresholds, v1.2 ALT_QUEUE_SIZE, PIO interrupts, and PIO_CONTROL.',
    [{ kind: 'tool', label: 'PIO Registers Explorer', href: '#hci-regs' }]),
  CH('h-regs-ring', 'hci', 'H10c · Ring header registers', 'hci/h10c-registers-ring.md', ['7.6'],
    'The Ring Headers preamble (RHS_CONTROL), bundle offsets, and all 24 per-bundle registers for CR/IBI setup, CHUNK_CONTROL, pointers, and SG.',
    [{ kind: 'tool', label: 'DMA Ring Simulator', href: '#hci-rings' }]),
  CH('h-regs-ext', 'hci', 'H10d · Extended capability registers', 'hci/h10d-registers-ext.md', ['7.7'],
    'Walking the EXTCAP_HEADER linked list and bit-level layouts for HW ID, Multi-Bus, IBI Credits, DBR, Debug, Scheduled Cmds, and Standby Mode.',
    [{ kind: 'tool', label: 'ExtCap Explorer', href: '#hci-regs' }]),
  CH('h-data', 'hci', 'H11 · Data structures (DAT, DCT, descriptors)', 'hci/h11-data-structures.md', ['8'],
    'Bit-exact layouts for DAT/DCT entries, DMA Transfer & Memory Descriptors, all 5 Command Descriptors, Responses, and 5 v1.2 IBI Status types.',
    [{ kind: 'tool', label: 'Command Descriptor Builder', href: '#hci-desc' }, { kind: 'tool', label: 'DAT / IBI Status Decoders', href: '#hci-tables' }]),
  CH('h-sys', 'hci', 'H12 · System bus implementations', 'hci/h12-system-bus.md', ['9', 'A'],
    'Mapping HCI onto PCIe (class 0x0C0A00, BAR0), USB (class 0x3C, bulk/EP0 without HCI DMA), and AMBA APB/AHB, plus Annex A version deltas.',
    [{ kind: 'tool', label: 'HCI System Bus Summary', href: '#hci-arch' }]),
];

const cache = {};
async function load(path) {
  if (typeof window !== 'undefined' && window.__I3C_BOOK_MD && path in window.__I3C_BOOK_MD) {
    return window.__I3C_BOOK_MD[path];
  }
  if (!(path in cache)) {
    const r = await fetch(`book/${path}`);
    cache[path] = r.ok ? await r.text() : null;
  }
  return cache[path];
}

export async function getOutline() {
  return OUTLINE;
}

const NUM_RE = /^#{1,6}\s+((?:\d+|[A-H])(?:\.\d+)*)\s/gm;
const covered = (md) => new Set([...md.matchAll(NUM_RE)].map((m) => m[1]));
const match = (p, num) => num === p || num.startsWith(p + '.');

export function ownerOf(spec, num) {
  let best = null, len = -1;
  for (const c of CHAPTERS) {
    if (c.spec !== spec) continue;
    for (const p of c.prefixes) if (match(p, num) && p.length > len) { best = c; len = p.length; }
  }
  return best;
}
const owns = (ch, num) => ownerOf(ch.spec, num) === ch;

function chapterPage(ch) {
  return {
    id: ch.id, title: ch.title, lede: ch.lede, xrefs: ch.xrefs,
    async render(el) {
      const ol = (await getOutline()).filter((o) => o.spec === ch.spec && owns(ch, o.num));
      el.innerHTML = '<p class="muted">Loading chapter…</p>';
      const md = await load(ch.file);
      if (md === null) { el.innerHTML = '<p class="bad">Could not load this chapter.</p>'; return; }
      const got = covered(md);
      const miss = ol.filter((o) => !got.has(o.num));
      const toc = [...md.matchAll(/^(#{2,3})\s+(.*)$/gm)].map((m) => `<li class="l${m[1].length}"><a href="#" data-t="${slug(m[2])}">${esc(m[2])}</a></li>`).join('');
      el.innerHTML = `<details class="booknav"><summary>In this chapter <span class="muted" style="font-weight:400">· ${ol.length - miss.length}/${ol.length} spec sections covered ✓${miss.length ? ` · missing: ${miss.map((o) => o.num).join(', ')}` : ''}</span></summary><ul class="btoc">${toc}</ul></details>
        <article class="book">${renderMarkdown(md.replace(/^# .*\n/, ''))}</article>`;
      el.querySelectorAll('.btoc a').forEach((a) => {
        a.onclick = (e) => {
          e.preventDefault();
          document.getElementById(a.dataset.t)?.scrollIntoView({ behavior: 'smooth' });
        };
      });
    },
  };
}

const coverage = {
  id: 'coverage',
  title: 'v1.2 Specification coverage map',
  lede: 'All 635 headings of MIPI I3C Basic v1.2 (328) and MIPI I3C HCI v1.2 (307). Click any section to open its chapter and scroll straight to that heading.',
  xrefs: [
    { kind: 'tool', label: 'Interactive Course', href: '#intro' },
    { kind: 'spec', label: 'Basic v1.2 B0', href: '#b-front' },
    { kind: 'spec', label: 'HCI v1.2 H1', href: '#h-overview' },
  ],
  async render(el) {
    el.innerHTML = '<p class="muted">Scanning all 38 textbook chapters…</p>';
    const ol = await getOutline();
    const got = { basic: new Set(), hci: new Set() };
    for (const ch of CHAPTERS) {
      if (ch.file) {
        const md = await load(ch.file);
        if (md) covered(md).forEach((n) => got[ch.spec].add(n));
      }
    }
    el.innerHTML = `
      <p>Every specification section is explained in original engineering prose crafted for this learning platform (without reproducing proprietary MIPI verbatim text). Filter or click any row to jump directly to that subsection.</p>
      <div class="row">
        <div><label>Filter 635 sections</label><input id="covF" size="28" placeholder="e.g. 4.3.8, credit, handoff, HDR-BT, 6.9.5…"></div>
        <div><label>Specification</label><select id="covS"><option value="">Both specs (635)</option><option value="basic">MIPI I3C Basic v1.2 (328)</option><option value="hci">MIPI I3C HCI v1.2 (307)</option></select></div>
      </div>
      <div id="covBody"></div>`;

    const paint = () => {
      const q = $('#covF', el).value.trim().toLowerCase();
      const sf = $('#covS', el).value;
      const part = (spec, name) => {
        if (sf && sf !== spec) return '';
        const allRows = ol.filter((o) => o.spec === spec);
        const nCov = allRows.filter((o) => got[spec].has(o.num)).length;
        const rows = allRows.filter((o) => !q || (`${o.num} ${o.title}`).toLowerCase().includes(q));
        if (q && !rows.length) return '';
        return `<h2>${name}: ${nCov} / ${allRows.length} sections (${Math.round((100 * nCov) / allRows.length)}%)${q ? ` · showing ${rows.length}` : ''}</h2>
          <div class="bar"><i style="width:${(100 * nCov) / allRows.length}%"></i></div>
          <div class="tscroll"><table><thead><tr><th>§</th><th>Section Heading</th><th>Chapter</th><th>Status</th></tr></thead><tbody>${rows.map((o) => {
            const c = ownerOf(spec, o.num);
            const deepHref = c ? `#${c.id}?sec=${encodeURIComponent(o.num)}` : '#coverage';
            return `<tr>
              <td class="mono"><a href="${deepHref}">${esc(o.num)}</a></td>
              <td><a href="${deepHref}" style="color:var(--ink);text-decoration:none">${esc(o.title)}</a></td>
              <td>${c ? `<a href="${deepHref}">${esc(c.title.split(' · ')[0])}</a>` : ''}</td>
              <td>${got[spec].has(o.num) ? '<span class="ok">✓</span>' : '<span class="muted">·</span>'}</td>
            </tr>`;
          }).join('')}</tbody></table></div>`;
      };
      $('#covBody', el).innerHTML = (part('basic', 'MIPI I3C Basic v1.2') + part('hci', 'MIPI I3C HCI v1.2')) || '<p class="muted">No sections match your filter.</p>';
    };
    $('#covF', el).oninput = paint;
    $('#covS', el).onchange = paint;
    paint();
  },
};

export const BOOK_BASIC = [coverage, ...CHAPTERS.filter((c) => c.spec === 'basic').map(chapterPage)];
export const BOOK_HCI = CHAPTERS.filter((c) => c.spec === 'hci').map(chapterPage);
