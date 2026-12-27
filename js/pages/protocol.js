import { V, B12, H12, RTLB, D, $, parseNum, parseBytes, esc } from '../lib/ui.js';
import * as i3c from '../lib/i3c.js';
import { renderWave } from '../lib/wave.js';
import { CCCS } from '../lib/ccc.js';

const daa = {
  id: 'daa',
  title: 'Dynamic Address & Group Assignment',
  lede: 'Complete v1.2 bus initialization, bit-by-bit 64-bit ENTDAA arbitration, open-drain address assignment, and write-only Group Addressing.',
  xrefs: [
    { kind: 'spec', label: 'B5 · Bus Init, DAA & Groups (§4.3.4)', href: '#b-daa' },
    { kind: 'spec', label: 'B8 · Group CCC Multicast (§4.3.7.4)', href: '#b-ccc1?sec=4.3.7.4' },
    { kind: 'rtl', label: 'rtl/i3c_od_arb.sv (Lab 05)', href: '#rtl-target' },
    { kind: 'tool', label: 'HCI Address Assignment (Lab 10)', href: '#hci-desc' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>Normative v1.2 bus initialization sequence</h2>
    <ol>
      <li><b>Initial slow <code>7E/W</code> header:</b> first broadcast uses <code>t<sub>HIGH_INIT</sub> ≥ 200 ns</code> so dual-mode targets disable their 50 ns spike filter ${B12('§4.3.4.2')}.</li>
      <li><b>Quiet &amp; clear state:</b> <code>DISEC (0x01)</code> disables unsolicited events during discovery; <code>RSTDAA (0x06)</code> clears stale dynamic and group addresses (if warm-restarting).</li>
      <li><b>Static-first fast paths (optional):</b> <code>SETAASA (0x29)</code> promotes all static addresses in one broadcast, or <code>SETDASA (0x87)</code> assigns specific static targets deterministically (allowing low addresses for high-priority IBIs).</li>
      <li><b><code>ENTDAA (0x07)</code> open-drain arbitration loop:</b>
        <ul>
          <li><code>Sr → 7E/R</code> (open-drain): every still-unaddressed I3C target ACKs simultaneously (holding ACK low until <code>SCL</code> falls!).</li>
          <li><b>64 arbitration clocks (open-drain):</b> targets shift out <code>{PID[47:0], BCR[7:0], DCR[7:0]}</code> MSB-first. Any target sending <code>1</code> (released) that samples <code>0</code> on <code>SCL</code> rise drops out until the next <code>Sr + 7E/R</code>.</li>
          <li><b>Assigned address (open-drain!):</b> controller clocks <code>{DA[6:0], odd_parity7(DA)}</code> in <b>open-drain</b> ${B12('§4.3.4.2 step 9')} ${RTLB('i3c_ctrl.sv')}. Winner verifies odd parity and ACKs (on parity mismatch <b>TE3</b>, winner NACKs and re-arbitrates next round; two consecutive NACKs abort DAA).</li>
          <li>Loop repeats at <code>Sr + 7E/R</code> until <b>nobody ACKs</b> (NACK) → controller sends <code>STOP</code>.</li>
        </ul>
      </li>
      <li><b>Post-discovery interrogation:</b> read <code>GETMXDS (0x94)</code> where <code>BCR[0]=1</code>, <code>GETCAPS (0x95)</code> where <code>BCR[5]=1</code> or <code>BCR[4]=1</code>, optionally broadcast <code>SETBUSCON (0x0C, 0x12)</code>, configure <code>SETMRL</code>/<code>SETMWL</code>/<code>SETGRPA</code>, broadcast <code>DEFTGTS</code>/<code>DEFGRPA</code> if Secondary Controllers exist, and enable <code>ENEC</code>.</li>
    </ol>

    <h2>Interactive ENTDAA simulator</h2>
    <p>Edit the 48-bit PIDs, BCRs, and DCRs below (note how Accel and Temp share the upper 35 PID bits and diverge only at bit 12 — matching <code>tb/tb_top.sv</code> targets T1 &amp; T2!):</p>
    <table id="devt"><thead><tr><th>Target</th><th>PID (48-bit hex)</th><th>BCR</th><th>DCR</th><th>Participates</th></tr></thead><tbody></tbody></table>
    <div class="row">
      <div><label>Starting dynamic address</label><input id="fa" class="mono" size="5" value="0x08"></div>
      <button type="button" class="btn" id="run">Run ENTDAA</button>
    </div>
    <div class="wave-wrap" id="w"></div>
    <div class="grid2">
      <div><b>Bit-level arbitration log</b><div class="log" id="log"></div></div>
      <div><b>Assigned addresses &amp; parity</b><div id="res"></div></div>
    </div>

    <h2>Address assignment &amp; Group Addressing CCCs (Basic v1.2 §4.3.4.4)</h2>
    <table>
      <tr><th>CCC</th><th>Code</th><th>Wire framing &amp; v1.2 rules</th></tr>
      <tr><td><b>SETDASA</b></td><td class="mono">0x87</td><td>Direct to target's <i>static</i> address, payload <code>new_DA &lt;&lt; 1</code>. Supported natively by HCI Address Assignment descriptors ${H12('§8.4.1')}.</td></tr>
      <tr><td><b>SETAASA</b></td><td class="mono">0x29</td><td>Broadcast, no payload: every target with a static address adopts it as its dynamic address (widely used on DDR5 SPD5 hubs) ${B12('§4.3.7.3.3')}.</td></tr>
      <tr><td><b>SETNEWDA</b></td><td class="mono">0x88</td><td>Direct to existing <i>dynamic</i> address, payload <code>new_DA &lt;&lt; 1</code>. Re-orders IBI priority on a live bus.</td></tr>
      <tr><td><b>RSTDAA</b></td><td class="mono">0x06</td><td>Broadcast only (direct <code>0x86</code> removed; NACKed by v1.2 targets). Clears dynamic address <b>and all group addresses</b>.</td></tr>
      <tr><td><b>SETGRPA</b></td><td class="mono">0x9B</td><td>Direct to target's dynamic address, payload <code>group_addr &lt;&lt; 1</code>. Capacity reported in <code>GETCAP2[5:4]</code> (0..3+ groups) ${B12('§4.3.7.3.5')}.</td></tr>
      <tr><td><b>RSTGRPA</b></td><td class="mono">0x2C / 0x9C</td><td>Broadcast disbands all groups; direct to a target DA removes that target from all groups; direct to a group address disbands that group.</td></tr>
      <tr><td><b>DEFGRPA</b></td><td class="mono">0x2B</td><td>Broadcasts group membership (<code>grp&lt;&lt;1, DCR_desc, count, member_DA&lt;&lt;1…</code>) to Secondary Controllers alongside <code>DEFTGTS (0x08)</code>.</td></tr>
    </table>
    <div class="callout warn">
      <b>Strict Group Address rules</b> ${B12('§4.3.4.4, §4.3.7.4')}
      Group addresses are <b>multicast write-only</b> (SDR and HDR). A controller must <b>never read</b> from a group address or send direct GET CCCs to it, and targets must <b>never initiate IBIs</b> using a group address. Allowed multicast direct SET CCCs: <code>ENEC</code>, <code>DISEC</code>, <code>ENTAS0–3</code>, <code>SETMWL</code>, <code>SETXTIME</code>, <code>ENDXFER</code>, <code>RSTGRPA</code> (and <code>MLANE</code> only for variant <code>01</code>).
    </div>`;

    const devs = [
      { name: 'Accel', pid: '0x04CC_0001_1000', bcr: '0x27', dcr: '0x44', on: true },
      { name: 'Temp', pid: '0x04CC_0001_0FFF', bcr: '0x06', dcr: '0x63', on: true },
      { name: 'SecCtrl', pid: '0x0A50_0000_0001', bcr: '0x67', dcr: '0x00', on: true },
      { name: 'Mag', pid: '0x0208_7F00_0002', bcr: '0x26', dcr: '0x45', on: false },
    ];
    const tbody = $('#devt tbody', el);
    devs.forEach((d, i) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><input data-i="${i}" data-k="name" value="${d.name}" size="8"></td>
        <td><input class="mono" data-i="${i}" data-k="pid" value="${d.pid}" size="18"></td>
        <td><input class="mono" data-i="${i}" data-k="bcr" value="${d.bcr}" size="5"></td>
        <td><input class="mono" data-i="${i}" data-k="dcr" value="${d.dcr}" size="5"></td>
        <td><input type="checkbox" data-i="${i}" data-k="on" ${d.on ? 'checked' : ''}></td>`;
      tbody.appendChild(tr);
    });
    tbody.addEventListener('input', (e) => {
      const x = e.target;
      devs[x.dataset.i][x.dataset.k] = x.type === 'checkbox' ? x.checked : x.value;
    });
    const run = () => {
      try {
        const list = devs.filter((d) => d.on).map((d) => ({
          name: d.name,
          pid: BigInt('0x' + d.pid.replace(/^0x/i, '').replace(/[_\s]/g, '')) & ((1n << 48n) - 1n),
          bcr: parseNum(d.bcr) & 0xff,
          dcr: parseNum(d.dcr) & 0xff,
        }));
        const { frame, log, assigned } = i3c.entdaa(list, parseNum($('#fa', el).value) & 0x7f);
        renderWave($('#w', el), frame, { W: 15 });
        $('#log', el).textContent = log.join('\n\n');
        $('#res', el).innerHTML = `<table><thead><tr><th>Round</th><th>Winner</th><th>Dynamic Addr</th><th>Odd PAR</th></tr></thead><tbody>${assigned.map((a, i) =>
          `<tr><td>${i + 1}</td><td><b>${esc(a.name)}</b></td><td class="mono">${i3c.hex(a.addr)}</td><td class="mono">${i3c.oddParity(a.addr)}</td></tr>`).join('')}</tbody></table>
          <p class="muted">Lowest 64-bit <code>{PID, BCR, DCR}</code> wins each open-drain round; restricted addresses (0x00–0x07, 0x7E &amp; Hamming-1 neighbors) are skipped automatically.</p>`;
      } catch (e) {
        $('#log', el).textContent = 'Input error: ' + e.message;
      }
    };
    $('#run', el).onclick = run;
    run();
  },
};

const ccc = {
  id: 'ccc',
  title: 'Common Command Codes & Defining Bytes',
  lede: 'Complete MIPI I3C Basic v1.2 CCC catalog: Broadcast vs Direct grammar, Defining Bytes, support tiers, and live waveform preview.',
  xrefs: [
    { kind: 'spec', label: 'B8 · CCC Formats & Framing (§4.3.7)', href: '#b-ccc1' },
    { kind: 'spec', label: 'B9 · All CCC Definitions (§4.3.7.3)', href: '#b-ccc2' },
    { kind: 'spec', label: 'B14 · Defining Byte Tables (§5.3–§5.4)', href: '#b-values' },
    { kind: 'rtl', label: 'rtl/i3c_tgt_ccc.sv (Lab 06)', href: '#rtl-target' },
  ],
  render(el) {
    el.innerHTML = `
    <div class="callout">
      <b>I3C Basic v1.2 CCC framing rules</b> ${B12('§4.3.7.1–§4.3.7.2')}
      <ul>
        <li><b>Bit 7 selects Broadcast vs Direct:</b> <code>0x00–0x7F</code> = Broadcast (<code>S → 7E/W → CCC → [DB] → [data] → P</code>); <code>0x80–0xFE</code> = Direct (<code>S → 7E/W → CCC → [DB] → Sr → DA/RnW → data… → [Sr → DA2/RnW…] → P</code>).</li>
        <li><b>Defining Byte placement:</b> when a Direct CCC takes a Defining Byte (e.g. <code>RSTACT 0x9A</code>, <code>GETCAPS 0x95</code> Fmt 2, <code>GETSTATUS 0x90</code> DB <code>0x91 PRECR</code>, <code>ENDXFER 0x92</code>, <code>MLANE 0x9D</code>), the Defining Byte is sent <b>right after the CCC code, BEFORE the first <code>Sr</code></b> ${H12('cmd DBP / DTT 5–7')}.</li>
        <li><b>Direct GET single-retry rule (§4.3.7.2.3):</b> if a target NACKs its address on a Direct GET CCC because data isn't ready yet, the controller sends <code>Sr + DA/R</code> <b>once</b>; a second NACK aborts that target.</li>
      </ul>
    </div>

    <div class="row">
      <div><label>Search CCC</label><input id="f" placeholder="e.g. RSTACT, GETCAPS, 0x95, group…" size="26"></div>
      <div><label>Framing</label><select id="ty"><option value="">All</option><option value="b">Broadcast (0x00–0x7F)</option><option value="d">Direct (0x80–0xFE)</option></select></div>
      <div><label>Basic v1.2 Support Tier</label><select id="tr"><option value="">All tiers</option><option value="Required">Required</option><option value="Conditional">Conditional</option><option value="Optional">Optional</option><option value="Non-Basic">Full I3C only</option></select></div>
    </div>
    <div class="wave-wrap" id="w"><span class="muted">Click any CCC row below to render its exact I3C Basic v1.2 bus waveform (including Defining Bytes).</span></div>
    <table id="t"></table>`;

    const fmt = (c) => (c === undefined ? '—' : i3c.hex(c));
    const badgeFor = (tier, sec) => tier === 'Non-Basic' ? `<span class="src s">⚑ Full I3C ${sec}</span>` : B12(sec);

    const showCcc = (c) => {
      const p = c.prev || {};
      let f;
      if (c.name === 'ENTDAA') f = i3c.entdaa([{ name: 'dev0', pid: 0x04cc00011000n, bcr: 0x27, dcr: 0x44 }], 0x08).frame;
      else if (c.name === 'ENTHDR0') f = i3c.hdrDdrTransfer({ rw: 0, cmd: 0x05, addr: 0x52, words: [0xa55a] });
      else if (c.d !== undefined && c.dir === 'R') f = i3c.cccDirect(c.d, 0x30, 1, p.rdata || [0x00], { defByte: p.db });
      else if (c.d !== undefined && c.b === undefined) f = i3c.cccDirect(c.d, c.name === 'SETDASA' ? 0x50 : 0x30, 0, p.data || [], { defByte: p.db });
      else f = i3c.cccBroadcast(c.b, p.data || [], { defByte: p.db });
      renderWave($('#w', el), f, { W: 20, title: `${c.name} (${c.b !== undefined ? fmt(c.b) : fmt(c.d)}) — ${c.sec}` });
    };

    const draw = () => {
      const q = $('#f', el).value.toLowerCase(), ty = $('#ty', el).value, trF = $('#tr', el).value;
      const rows = CCCS.filter((c) =>
        (!q || (c.name + ' ' + c.what + ' ' + c.pay + ' ' + fmt(c.b) + ' ' + fmt(c.d) + ' ' + c.sec).toLowerCase().includes(q)) &&
        (!ty || c[ty] !== undefined) &&
        (!trF || c.tier === trF)
      );
      $('#t', el).innerHTML = `<thead><tr><th class="mono">Bcast</th><th class="mono">Direct</th><th>CCC</th><th>Tier</th><th>Dir</th><th>Payload / Defining Bytes</th><th>Purpose</th></tr></thead><tbody>` +
        rows.map((c) => `<tr data-n="${CCCS.indexOf(c)}" style="cursor:pointer">
          <td class="mono">${fmt(c.b)}</td><td class="mono">${fmt(c.d)}</td>
          <td><b>${esc(c.name)}</b><br>${badgeFor(c.tier, c.sec)}</td>
          <td>${esc(c.tier)}</td><td>${esc(c.dir)}</td>
          <td>${esc(c.pay)}</td><td>${esc(c.what)}</td>
        </tr>`).join('') + `</tbody>`;
    };

    $('#t', el).addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-n]');
      if (!tr) return;
      el.querySelectorAll('tr.hl').forEach((x) => x.classList.remove('hl'));
      tr.classList.add('hl');
      showCcc(CCCS[tr.dataset.n]);
    });
    el.querySelectorAll('input,select').forEach((x) => { x.oninput = draw; });
    draw();
    showCcc(CCCS.find((c) => c.name === 'GETCAPS'));
  },
};

const ibi = {
  id: 'ibi',
  title: 'IBI, MDB, Hot-Join, Handoff & Timing',
  lede: 'Target-initiated requests, Mandatory Data Byte groups, Hot-Join, the 7-step Secondary Controller handoff, and Async Mode 0 timestamps.',
  xrefs: [
    { kind: 'spec', label: 'B6 · Hot-Join (§4.3.5)', href: '#b-hj' },
    { kind: 'spec', label: 'B7 · IBIs & MDB (§4.3.6)', href: '#b-ibi' },
    { kind: 'spec', label: 'B18 · Secondary Controller (§6.5)', href: '#b-sec' },
    { kind: 'spec', label: 'B19 · Timing Control (§6.6)', href: '#b-tc' },
    { kind: 'rtl', label: 'rtl/i3c_tgt.sv (Lab 07)', href: '#rtl-target' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>Three target-initiated headers over open-drain arbitration</h2>
    <table>
      <tr><th>Event</th><th>Arbitrated Header</th><th>Bus precondition</th><th>ENEC bit &amp; rejection behavior ${B12('§4.3.5–§4.3.6')}</th></tr>
      <tr><td><b>In-Band Interrupt (IBI)</b></td><td class="mono">{own_DA[6:0], 1'b1} (R)</td><td><code>START</code> or <code>Bus Available</code> (≥ 1 µs)</td><td><code>bit0 ENINT</code>. On ACK + <code>BCR[2]=1</code>, target sends <b>MDB</b> + optional bytes (up to MRL IBI limit). On arbitration loss, target must wait for next <code>Bus Available</code> (<code>lost_wait_avail</code>) ${RTLB('i3c_tgt.sv')}.</td></tr>
      <tr><td><b>Controller Role Request (CRR)</b></td><td class="mono">{own_DA[6:0], 1'b0} (W)</td><td><code>START</code> or <code>Bus Available</code> (≥ 1 µs)</td><td><code>bit1 ENCR</code> (requires <code>BCR[7:6]=01</code>). ACK means Active Controller noticed and will run handoff preparation + <code>GETACCCR</code>.</td></tr>
      <tr><td><b>Hot-Join (HJ)</b></td><td class="mono">{7'h02, 1'b0} (02/W)</td><td><code>Bus Idle</code> (≥ 200 µs) or passive on <code>7E</code></td><td><code>bit3 ENHJ</code>. Highest priority besides <code>0x01</code>! On ACK, Active Controller runs <code>ENTDAA</code> after <code>STOP</code>; on NACK + <code>DISEC DISHJ</code>, target stops retrying.</td></tr>
    </table>

    <h2>Interactive IBI arbitration simulator &amp; MDB Group decoder</h2>
    <div class="grid2">
      <div class="card">
        <b>Requesters &amp; controller policy</b>
        <table id="rq"><thead><tr><th>Target</th><th>Dyn Addr</th><th>Raising IBI</th></tr></thead><tbody></tbody></table>
        <div class="row">
          <div><label>Controller</label><select id="ack"><option value="1">ACK IBI</option><option value="0">NACK IBI</option></select></div>
          <div><label>MDB byte</label><input id="mdb" class="mono" size="6" value="0xAE"></div>
          <div><label>Extra bytes</label><input id="ext" class="mono" size="10" value="0x42"></div>
          <div><label><input type="checkbox" id="pl" checked> BCR[2]=1</label></div>
        </div>
      </div>
      <div class="card">
        <b>Mandatory Data Byte (MDB) v1.2 decoder</b> ${B12('§4.3.6.2.1, §5.5')}
        <p class="muted">Try <code>0xAE</code> (MCTP Pending Read Notification), <code>0x81</code> (Async Mode 0 Timing), <code>0x2E</code> (I3C WG generic error), or <code>0x05</code> (Vendor):</p>
        <div id="mdbd"></div>
      </div>
    </div>
    <div class="wave-wrap" id="w"></div>
    <div class="log" id="log"></div>

    <h2>Hot-Join request (<code>7'h02/W</code>)</h2>
    <p>Basic v1.2 distinguishes <b>standard Hot-Join</b> (target waits for <code>t<sub>IDLE</sub> ≥ 200 µs</code> and pulls <code>SDA</code> low) from <b>passive Hot-Join</b> (unaddressed target waits until the controller sends a <code>START</code> and arbitrates <code>02/W</code> against <code>7E/W</code>, requiring no free-running 200 µs oscillator!) ${B12('§4.3.5.1')}.</p>
    <div class="row"><div><label>Controller response</label><select id="hj"><option value="1">ACK Hot-Join (run ENTDAA next)</option><option value="0">NACK Hot-Join</option></select></div></div>
    <div class="wave-wrap" id="w2"></div>

    <h2>Secondary Controller Role Handoff: 5 prep steps + 7 electrical overlap steps</h2>
    <div class="grid2">
      <div class="card">
        <b>Phase A · Protocol preparation</b> ${B12('§6.5.3.1')}
        <ol>
          <li>Optional <code>GETSTATUS</code> check (abort if <code>[7:6] == 2'b11</code> not ready).</li>
          <li>Broadcast <code>DISEC</code> so no IBI/HJ interrupts the transition.</li>
          <li>Reset or harmonize <code>MLANE</code> if multi-lane was active.</li>
          <li>Send <code>ENTASx</code> if recipient's <code>GETMXDS(CRHDLY 0x91)</code> requests one.</li>
          <li>If deep-sleep capable (<code>CRCAP2[2]=1</code> or <code>PRECR[0]=1</code>), broadcast <code>DEFTGTS</code> + <code>DEFGRPA</code> and poll <code>GETSTATUS(PRECR 0x91)</code> until <code>[1:0] == 2'b00</code>.</li>
        </ol>
      </div>
      <div class="card">
        <b>Phase B · <code>GETACCCR (0x91)</code> + 7-step overlap</b> ${B12('§6.5.3.2')}
        <ol>
          <li>Send direct <code>GETACCCR (0x91)</code>; Secondary returns <code>{own_DA[6:0], odd_parity7(DA)}</code>.</li>
          <li>Current Controller (CCR) <b>must issue <code>STOP</code> immediately</b> (<code>Sr</code> cancels handoff!) and hold <code>SDA</code> via its <b>open-drain pull-up</b>.</li>
          <li>New Controller (NCR) sees <code>STOP</code>, drives <code>SCL</code> high <i>in parallel</i> with CCR, and enables its own <code>SDA</code> pull-up.</li>
          <li>After <code>t<sub>CRHPOverlap</sub> ≥ t<sub>DIG_OD_L</sub></code>, CCR tristates <code>SCL</code> and turns off its pull-up.</li>
          <li>NCR waits <code>t<sub>NEWCRLock</sub> ≥ t<sub>AVAL</sub></code>, then issues <code>START + 7E</code> within 100 µs (else CCR's <b>CE3 watchdog</b> tests <code>SDA</code> low and reclaims the bus!).</li>
        </ol>
      </div>
    </div>

    <h2>Timing Control: Async Mode 0 event timestamp calculator (Basic v1.2 §6.6)</h2>
    <p>When enabled via <code>SETXTIME (0x28/0x98, sub-cmd 0xDF)</code>, a target starts counter <code>T_C1</code> at the internal sensor event, stops <code>T_C1</code> and starts <code>T_C2</code> at <code>EOT_C1</code> (1st <code>SCL</code> rise after IBI ACK), and stops <code>T_C2</code> at <code>EOT_C2</code> (1st <code>SCL</code> rise after MDB T-bit), sending <code>MDB(3'b100_xxxxx) · T_C1_LSB · T_C1_MSB · T_C2</code>. The controller stamps <code>C_REF</code> at <code>EOT_C1</code> and measures <code>C_C2</code> across <code>EOT_C1→EOT_C2</code> (HCI prepends both 64-bit counters automatically when <code>DAT.TS=1</code>!) ${B12('§6.6.2')} ${H12('§6.9.3')}:</p>
    <div class="card">
      <div class="row">
        <div><label>Controller C_REF (ticks)</label><input id="tcRef" class="mono" size="10" value="1000000"></div>
        <div><label>Controller C_C2 (ticks over 9-bit MDB)</label><input id="tcCc2" class="mono" size="8" value="720"></div>
        <div><label>Target T_C1 (16-bit)</label><input id="tcTc1" class="mono" size="7" value="450"></div>
        <div><label>Target T_C2 (8-bit)</label><input id="tcTc2" class="mono" size="6" value="18"></div>
      </div>
      <div id="tcOut" class="fieldinfo"></div>
    </div>`;

    const rq = [
      { name: 'Accel', addr: 0x09, on: true },
      { name: 'Temp', addr: 0x0a, on: true },
      { name: 'Hub', addr: 0x14, on: false },
    ];
    const tbody = $('#rq tbody', el);
    rq.forEach((r, i) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${r.name}</td><td><input class="mono" data-i="${i}" data-k="addr" value="${i3c.hex(r.addr)}" size="5"></td><td><input type="checkbox" data-i="${i}" data-k="on" ${r.on ? 'checked' : ''}></td>`;
      tbody.appendChild(tr);
    });

    const draw = () => {
      el.querySelectorAll('#rq input').forEach((x) => {
        const r = rq[x.dataset.i];
        if (x.dataset.k === 'on') r.on = x.checked;
        else r.addr = parseNum(x.value) & 0x7f;
      });
      const mdbVal = parseNum($('#mdb', el).value) & 0xff;
      const mdbRows = i3c.decodeMDB(Number.isNaN(mdbVal) ? 0 : mdbVal);
      $('#mdbd', el).innerHTML = `<table><thead><tr><th>Bits</th><th>Field</th><th>Val</th><th>Meaning</th></tr></thead><tbody>${mdbRows.map((r) =>
        `<tr><td class="mono">${r.bits}</td><td>${r.name}</td><td class="mono">${r.val}</td><td>${r.text}</td></tr>`).join('')}</tbody></table>`;

      const act = rq.filter((r) => r.on);
      if (!act.length) {
        $('#w', el).innerHTML = '<span class="muted">Select at least one requesting target.</span>';
        $('#log', el).textContent = '';
      } else {
        const extra = $('#pl', el).checked ? parseBytes($('#ext', el).value) : [];
        const { frame, log } = i3c.ibi(act, { ackIt: $('#ack', el).value === '1', mdb: $('#pl', el).checked ? mdbVal : null, extra });
        renderWave($('#w', el), frame);
        $('#log', el).textContent = log.join('\n');
      }
      renderWave($('#w2', el), i3c.hotJoin($('#hj', el).value === '1'));

      const cRef = parseFloat($('#tcRef', el).value) || 0;
      const cC2 = parseFloat($('#tcCc2', el).value) || 0;
      const tC1 = parseFloat($('#tcTc1', el).value) || 0;
      const tC2 = parseFloat($('#tcTc2', el).value) || 1;
      const delta = cC2 * (tC1 / tC2);
      const ts = cRef - delta;
      $('#tcOut', el).innerHTML = `<span class="mono"><b>Event Timestamp C<sub>TS</sub></b> = C<sub>REF</sub> − C<sub>C2</sub> × (T<sub>C1</sub> / T<sub>C2</sub>) = ${cRef} − ${cC2} × (${tC1} / ${tC2}) = <b>${ts.toFixed(1)} controller ticks</b></span> (event occurred <b>${delta.toFixed(1)}</b> controller ticks before <code>EOT_C1</code> — self-calibrates target RC oscillator drift on every IBI!)`;
    };
    el.querySelectorAll('input,select').forEach((x) => { x.oninput = draw; });
    draw();
  },
};

const hdr = {
  id: 'hdr',
  title: 'HDR-DDR (F001), HDR-BT (F003) & Multi-Lane',
  lede: 'Dual-edge 20-bit HDR-DDR words with exact CRC-5 and PRE0 flow control, plus byte-stream HDR-BT across 1/2/4 lanes with CRC-16/32.',
  xrefs: [
    { kind: 'spec', label: 'B15 · HDR Common Rules (§6.1)', href: '#b-hdr' },
    { kind: 'spec', label: 'B16 · HDR-DDR F001 (§6.2)', href: '#b-ddr' },
    { kind: 'spec', label: 'B17 · HDR-BT F003 (§6.4)', href: '#b-bt' },
    { kind: 'spec', label: 'B20 · Multi-Lane F006 (§6.7)', href: '#b-ml' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>HDR modes in MIPI I3C Basic v1.2 vs Full I3C</h2>
    <p>Broadcast <code>ENTHDRx (0x20 + x)</code> switches the bus into HDR at the <b>falling edge of C9 (the CCC T-bit clock)</b> ${B12('§6.1.4.1')}. Targets not supporting mode <code>x</code> enter "wait for HDR Exit" immediately. <b>Every I3C target — even SDR-only — must detect the 4-fall HDR Exit Pattern</b> ${B12('§4.3.10.2')}.</p>
    <table>
      <tr><th>Mode</th><th>CCC</th><th>Feature ID &amp; Status</th><th>Framing &amp; Throughput</th></tr>
      <tr><td><b>HDR-DDR</b></td><td class="mono">0x20</td><td><b>F001 · In I3C Basic v1.2</b> (HCI MODE 6)</td><td>2-bit preamble + 16-bit payload + 2-bit interleaved parity = 20 bits in 10 SCL clocks + 12-edge CRC-5 word (~20 Mbit/s payload at 12.5 MHz).</td></tr>
      <tr><td><b>HDR-TSP / TSL</b></td><td class="mono">0x21 / 0x22</td><td>F002 · Full I3C only (HCI MODE 5)</td><td>Ternary coding on both SCL &amp; SDA (TSP pure bus only; TSL tolerates spike-filtered I2C).</td></tr>
      <tr><td><b>HDR-BT</b></td><td class="mono">0x23</td><td><b>F003 · In I3C Basic v1.2</b> (HCI MODE 7)</td><td>LSB-first DDR byte stream across <b>1, 2, or 4 lanes</b> (<code>MLANE 0x2D/0x9D</code>): 7B Header + 33B Data blocks + 6B CRC-16/32 block (up to ~100 Mbit/s on 4 lanes!).</td></tr>
    </table>

    <h2>HDR-DDR (F001): Command parity-adjust, PRE0 flow control &amp; CRC-5</h2>
    <div class="grid2">
      <div class="card">
        <b>Command Word &amp; Interleaved Parity</b> ${B12('§6.2.3.2–§6.2.3.3')}
        <ul>
          <li><code>[15]</code> <code>R/W</code> (1 = Read, 0 = Write), <code>[14:8]</code> 7-bit Command Code, <code>[7:1]</code> 7-bit Target DA.</li>
          <li><code>[0]</code> <b>Parity Adjust</b> = XOR of even bits <code>[14,12,10,8,6,4,2]</code> so that <b><code>PA0</code> is always <code>1</code></b>! That parks <code>SDA</code> high at the end of the Command Word so turnaround to the open-drain <code>PRE0</code> ACK is glitch-free.</li>
          <li><code>PA1</code> = XOR of odd bits <code>D15,D13…D1</code>; <code>PA0</code> = XOR of even bits <code>D14,D12…D0</code> <b>inverted</b> (<code>^ 1</code>).</li>
          <li class="muted"><i>Spec erratum note (Annex F.4):</i> printed example <code>0x852B</code> forgot <code>addr&lt;&lt;1</code>; read cmd <code>0x05</code> to <code>0x2B</code> encodes to <b><code>0x8557</code></b> (<code>PA=01</code>) ${B12('B22')}.</li>
        </ul>
      </div>
      <div class="card">
        <b>Context-Dependent Preambles &amp; CRC-5</b> ${B12('§6.2.3.2, §6.2.3.6')}
        <ul>
          <li><code>PRE1</code> is driven by the sender; <code>PRE0</code> is an open-drain vote by the receiver!</li>
          <li><b>After Command:</b> <code>10</code> = Target ACK (pulled <code>PRE0=0</code>); <code>11</code> = Target NACK (writes NACKable if <code>ENDXFER 0xF7[4]=0</code>).</li>
          <li><b>After Data:</b> <code>01</code> = normal end → <b>CRC Word</b>; <code>11</code> = next Data Word; <code>10</code> = early abort (controller on read; target on write if <code>ENDXFER 0xF7[5]=0</code>).</li>
          <li><b>CRC Word (6 clocks = 12 edges):</b> <code>PRE 01</code> + token <code>4'hC (1100)</code> + <b>5-bit CRC-5</b> (poly <code>x⁵+x²+1</code>, init <code>0x1F</code>, MSB-first over CMD + DATA payloads) + setup bit <code>1</code>.</li>
        </ul>
      </div>
    </div>

    <div class="card">
      <b>Interactive HDR-DDR Transaction, Parity &amp; CRC-5 Simulator</b> ${B12('§6.2')}
      <div class="row">
        <div><label>Spec Golden Preset</label><select id="ddrPre">
          <option value="0,0x05,0x52,0xA55A,exit">Spec Write: cmd 0x05 → 0x52, data 0xA55A (CMD=0x05A5, CRC5=0x13)</option>
          <option value="1,0x03,0x0A,0x1234 0x5678,exit">Spec Read: cmd 0x03 ← 0x0A, data 0x1234 0x5678 (CMD=0x8315, CRC5=0x0F)</option>
          <option value="1,0x05,0x2B,0xCAFE,restart">Annex F.4 Fixed: read 0x05 ← 0x2B (CMD=0x8557) + HDR Restart</option>
        </select></div>
        <div><label>Dir</label><select id="rw"><option value="0">Write (0)</option><option value="1">Read (1)</option></select></div>
        <div><label>Cmd (7b)</label><input id="cc" class="mono" size="5" value="0x05"></div>
        <div><label>Target DA</label><input id="ca" class="mono" size="5" value="0x52"></div>
        <div><label>16-bit Data Words</label><input id="dw" class="mono" size="16" value="0xA55A"></div>
        <div><label>Ending</label><select id="em"><option value="exit">HDR Exit (4↓) + P</option><option value="restart">HDR Restart (2↓↑)</option><option value="nack">Target NACK (PRE=11)</option></select></div>
      </div>
      <div id="ddrInfo" class="fieldinfo"></div>
      <div class="wave-wrap" id="wDdr"></div>
    </div>

    <h2>HDR-BT (F003, <code>ENTHDR3 0x23</code>) &amp; Multi-Lane (<code>MLANE</code> F006)</h2>
    <div class="grid2">
      <div class="card">
        <b>HDR-BT Block Architecture (LSB-first)</b> ${B12('§6.4')}
        <ul>
          <li><b>Header Block (7 B):</b> <code>Addr ({DA, RnW})</code>, <code>Cmd0..3</code>, <code>Control</code> (CRC-16 vs CRC-32, optional <b>target-driven SCL</b> on reads, v1.2 zero-data write framing), <code>Transition</code> (<code>b0=Park1</code>, <code>b1=ACK</code> on <code>SDA[0]</code>).</li>
          <li><b>Data Blocks (0..N × 33 B):</b> 1B <code>Transition_Control</code> (<code>b1=0</code> receiver abort; lone <code>0x13</code> = read Data Block Delay up to <code>t<sub>BT_DBD</sub> ≤ 1024</code>) + 32B payload.</li>
          <li><b>CRC Block (6 B):</b> <code>Control</code> + 2B CRC-16 (poly <code>0x8005</code>, init <code>0xFFFF</code>) or 4B CRC-32 (JAMCRC <code>0x04C11DB7</code>, init <code>0xFFFFFFFF</code>, no final XOR) + <code>Transition_Verify</code> (receiver pulls <code>b1=0</code> to confirm CRC OK!).</li>
        </ul>
      </div>
      <div class="card">
        <b>HDR-BT CRC-16 / CRC-32 Calculator &amp; Multi-Lane</b> ${B12('§6.4.4, §6.7')}
        <p class="muted"><code>MLANE (0x2D/0x9D, DB 0x23)</code> scales HDR-BT across <code>SDA[3:0]</code>: Coding 0 compatible (<code>0x00</code> 1L, <code>0x01</code> 2L, <code>0x03</code> 4L) keeps headers 1-lane; Coding 3 (<code>0x19/0x1B</code>) &amp; Coding 7 (<code>0x3B</code> all 4-lane) are sticky until broadcast reset <code>0x7F</code>.</p>
        <div class="row"><div><label>Wire bytes (Transition_Ctrl + Data, hex)</label><input id="btBytes" class="mono" size="22" value="0xF7"></div></div>
        <div id="btOut" class="fieldinfo"></div>
      </div>
    </div>`;

    const parseWords16 = (s) => s.trim().split(/[\s,]+/).filter(Boolean).map((x) => parseNum(x) & 0xffff);
    const updDdr = () => {
      const rw = Number($('#rw', el).value);
      const cmd = parseNum($('#cc', el).value) & 0x7f;
      const addr = parseNum($('#ca', el).value) & 0x7f;
      const words = parseWords16($('#dw', el).value);
      const em = $('#em', el).value;
      const cmdW = i3c.hdrDdrCmdWord(rw, cmd, addr);
      const [cPa1, cPa0] = i3c.hdrDdrParity(cmdW);
      const crc5 = i3c.hdrDdrCrc5([cmdW, ...words]);
      $('#ddrInfo', el).innerHTML = `<span class="mono"><b>CMD Word</b> = ${i3c.hex(cmdW, 4)} (${i3c.bin(cmdW, 16).replace(/(.{4})/g, '$1 ').trim()}) · Parity-adjust bit[0]=${cmdW & 1} → <b>PA=${cPa1}${cPa0}</b> (PA0=1 ✓) &nbsp;|&nbsp; <b>CRC-5</b> = <b>${i3c.hex(crc5, 2)} (${i3c.bin(crc5, 5)})</b> · CRC Word = <code>01_1100_${i3c.bin(crc5, 5)}_1</code></span>`;
      const f = i3c.hdrDdrTransfer({ rw, cmd, addr, words: words.length ? words : [0], nack: em === 'nack', endMode: em === 'restart' ? 'restart' : 'exit' });
      renderWave($('#wDdr', el), f, { W: 22 });
    };
    $('#ddrPre', el).onchange = () => {
      const [rw, cc, ca, dw, em] = $('#ddrPre', el).value.split(',');
      $('#rw', el).value = rw; $('#cc', el).value = cc; $('#ca', el).value = ca; $('#dw', el).value = dw; $('#em', el).value = em;
      updDdr();
    };
    const updBt = () => {
      const bs = parseBytes($('#btBytes', el).value);
      const c16 = i3c.hdrBtCrc16(bs);
      const c32 = i3c.hdrBtCrc32(bs);
      $('#btOut', el).innerHTML = `<span class="mono"><b>CRC-16</b> (mandatory) = <b>${i3c.hex(c16, 4)}</b> &nbsp;|&nbsp; <b>CRC-32</b> (GETCAP3[5]=1) = <b>0x${c32.toString(16).toUpperCase().padStart(8, '0')}</b></span>`;
    };
    ['#rw', '#cc', '#ca', '#dw', '#em'].forEach((id) => { $(id, el).oninput = updDdr; });
    $('#btBytes', el).oninput = updBt;
    updDdr();
    updBt();
  },
};

const errors = {
  id: 'errors',
  title: 'Errors, Target Reset & Bus Recovery',
  lede: 'Normative Basic v1.2 TE0–TE6, DBR, CE0–CE3, the 14-transition Target Reset Pattern (same-frame rule), and HCI ERR_STATUS mapping.',
  xrefs: [
    { kind: 'spec', label: 'B10 · SDR Error Detection (§4.3.8)', href: '#b-err' },
    { kind: 'spec', label: 'B11 · Target Reset (§4.3.9)', href: '#b-rst' },
    { kind: 'spec', label: 'B12 · HDR Pattern Tolerance (§4.3.10)', href: '#b-hdrtol' },
    { kind: 'spec', label: 'H7 · HCI Errors & Recovery (§6.13–§6.15)', href: '#h-err' },
    { kind: 'rtl', label: 'rtl/i3c_tgt.sv & i3c_cond_det.sv', href: '#rtl-target' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>Target-detected SDR errors (Basic v1.2 §4.3.8.1) ${B12('§4.3.8.1')}</h2>
    <table>
      <tr><th>Type</th><th>Exact v1.2 detection condition</th><th>Required recovery</th><th>RTL</th></tr>
      <tr><td><b>TE0</b></td><td>Once target has a dynamic address: header after <code>S</code> or <code>Sr</code> is <code>3E/5E/6E/76/7A/7C/7F + W</code> (1 bit-flip from <code>7E/W</code>) or <code>7E + R</code> outside ENTDAA</td><td>Go deaf immediately until <b>HDR Exit Pattern</b> (4 SDA falls while SCL low + <code>P</code>), or optionally > <b>60 µs</b> of <code>SCL=SDA=1</code> then next <code>S</code>/<code>P</code> (§4.3.8.1.9)</td><td>${RTLB('i3c_tgt.sv')}</td></tr>
      <tr><td><b>TE1</b></td><td>Odd-parity T-bit error on a CCC command byte (could have been <code>ENTHDRx</code>!)</td><td>Same as <b>TE0</b>: wait for <b>HDR Exit Pattern</b> (or optional 60 µs high rule)</td><td>${RTLB('i3c_tgt.sv')}</td></tr>
      <tr><td><b>TE2</b></td><td>Odd-parity T-bit error on a write data byte (or CCC defining/payload byte)</td><td>Drop remaining bytes until <b><code>Sr</code> or <code>STOP</code></b></td><td>${RTLB('i3c_tgt.sv')}</td></tr>
      <tr><td><b>TE3</b></td><td>Odd-parity PAR bit error on the 7-bit dynamic address assigned during ENTDAA</td><td><b>NACK</b> the address, keep no DA, re-arbitrate on the next <code>Sr + 7E/R</code></td><td>${RTLB('i3c_tgt.sv')}</td></tr>
      <tr><td><b>TE4</b></td><td>Header after <code>Sr</code> inside ENTDAA is anything other than <code>7E/R</code></td><td><b>NACK</b>, exit DAA mode, wait for <b><code>STOP</code></b></td><td>${RTLB('i3c_tgt.sv')}</td></tr>
      <tr><td><b>TE5</b></td><td>Illegally formatted CCC (e.g. <code>RnW=0</code> on GET-only <code>GETBCR</code>, or <code>RnW=1</code> on SET-only <code>SETGRPA</code>)</td><td><b>NACK</b> after target address, wait for <code>Sr</code> or <code>STOP</code></td><td>${RTLB('i3c_tgt_ccc.sv')}</td></tr>
      <tr><td><b>TE6</b> (opt.)</td><td>Monitoring mismatch: target drives read bit on <code>SDA</code> (outside arbitration) and samples opposite level</td><td>Release <code>SDA</code> immediately, wait for <code>Sr</code> or <code>STOP</code></td><td>${B12('§4.3.8.1.7')}</td></tr>
      <tr><td><b>DBR</b> (opt.)</td><td><b>Dead Bus Recovery:</b> controller-capable target pulls <code>SDA</code> low and sees no <code>SCL</code> fall within <b>50 ms</b> (<code>ENTAS3 t<sub>CAS</sub></code> max)</td><td>Verify <code>SCL</code> is still high, pull <code>SCL</code> low to complete <code>START</code>, and claim Active Controller role</td><td>${H12('ExtCap 0x0B')}</td></tr>
    </table>
    <p>Targets latch protocol errors in <b><code>GETSTATUS</code> Format 1 bit 5</b>, which <b>self-clears</b> when a <code>GETSTATUS</code> read completes ${B12('§4.3.7.3.14')} ${RTLB('i3c_tgt_ccc.sv')}.</p>

    <h2>Controller-detected SDR errors (Basic v1.2 §4.3.8.2) ${B12('§4.3.8.2')}</h2>
    <table>
      <tr><th>Type</th><th>What went wrong</th><th>Normative recovery</th></tr>
      <tr><td><b>CE0</b></td><td>Illegally formatted CCC response from target (e.g. 1 byte returned on 2-byte <code>GETMWL</code>)</td><td>Abort transfer, issue <code>STOP</code>, retry</td></tr>
      <tr><td><b>CE1</b></td><td>Controller monitoring error: <code>sda_i != sda_o</code> while driving push-pull (or OD low) outside arbitration</td><td>Abort immediately, issue <code>STOP</code>, retry ${RTLB('i3c_ctrl_biteng.sv')}</td></tr>
      <tr><td><b>CE2</b></td><td><b>No ACK to broadcast <code>7E/W</code></b> (e.g. all targets went deaf after <code>TE0</code>/<code>TE1</code>!)</td><td>Emit <b>HDR Exit Pattern + <code>STOP</code></b> to resynchronize every target on the bus ${RTLB('i3c_ctrl.sv')}</td></tr>
      <tr><td><b>CE3</b></td><td>New controller fails to drive <code>START</code> within <code>max(100 µs, CRHDLY)</code> after <code>GETACCCR + STOP</code></td><td>Test bus by pulling <code>SDA</code> low; if new controller still doesn't pull <code>SCL</code> low, pull <code>SCL</code> low and reclaim Active Controller role</td></tr>
    </table>

    <h2>In-band Target Reset (<code>RSTACT</code> + 14-transition Target Reset Pattern)</h2>
    <div class="callout warn">
      <b>Critical hardware rule: Same-frame requirement &amp; quiet interval</b> ${B12('§4.3.9.3')} ${RTLB('i3c_ctrl_biteng.sv, i3c_tgt_ccc.sv')}
      <ul>
        <li><b>Same-frame rule:</b> A target clears its armed <code>RSTACT</code> action on the <b>first <code>SCL</code> falling edge after a <code>START</code></b> (not <code>Sr</code>!). Therefore, <code>RSTACT (0x2A / 0x9A)</code> and the Target Reset Pattern <b>must be sent in the same frame</b> without an intervening <code>STOP</code> (in HCI, use <code>MIPI_CMD = 0x4</code> RSTACT critical section <code>0x2..0x3</code> or <code>TOC=0</code>!).</li>
        <li><b>14 transitions + quiet <code>t<sub>DIG_H</sub></code>:</b> Hold <code>SCL</code> low while <code>SDA</code> toggles <b>14 times</b> (7 falls + 7 rises, starting high and ending high), hold a quiet period ≥ <code>t<sub>DIG_H</sub></code> (32 ns) before raising <code>SCL</code>, then issue <b><code>Sr</code> followed by <code>STOP</code></b>.</li>
        <li><b>Default 2-strike escalation:</b> If a target is stuck (e.g. in TE0) and missed <code>RSTACT</code>, the 1st unconfigured pattern resets its <b>I3C peripheral</b>, and a 2nd pattern (with no <code>RSTACT</code> or <code>GETSTATUS</code> between them) escalates to a <b>whole-target / chip reset</b>!</li>
      </ul>
    </div>

    <div class="card">
      <b>Interactive Recovery &amp; Target Reset Waveform Explorer</b>
      <div class="row">
        <div><label>Recovery waveform</label><select id="recMode">
          <option value="ce2">CE2 Recovery: 7E/W NACK → 4-fall HDR Exit Pattern + STOP</option>
          <option value="rst_b">Broadcast RSTACT (0x2A, DB=0x01 Peripheral) + 14-edge Target Reset + Sr + P</option>
          <option value="rst_d">Direct RSTACT (0x9A, DB=0x02 Whole Chip → 0x30) + 14-edge Target Reset + Sr + P</option>
        </select></div>
        <div><label>Decode RSTACT time byte (GET DB 0x81–0x83)</label><input id="rtByte" class="mono" size="6" value="0x05"></div>
      </div>
      <div id="rtInfo" class="fieldinfo"></div>
      <div class="wave-wrap" id="wRec"></div>
    </div>

    <h2>HCI v1.2 Response <code>ERR_STATUS [31:28]</code> mapping ${H12('§8.5')}</h2>
    <table>
      <tr><th class="mono">Code</th><th>HCI v1.2 Name</th><th>Meaning &amp; queue behavior</th></tr>
      ${[
        ['0x0', 'SUCCESS', 'Completed cleanly (permitted short reads return 0x0 with actual byte count in DATA_LENGTH).'],
        ['0x1', 'CRC', 'HDR-DDR CRC-5 or HDR-BT CRC-16/32 mismatch.'],
        ['0x2', 'PARITY', 'SDR T-bit parity or HDR parity error.'],
        ['0x3', 'FRAME', 'HDR preamble/token framing error.'],
        ['0x4', 'ADDR_HEADER', 'Broadcast 7E/W NACKed (CE2) or header arbitration lost when unrecoverable.'],
        ['0x5', 'NACK', 'Target NACKed its dynamic/static address (after DEV_NACK_RETRY_CNT retries) or ENTDAA address.'],
        ['0x6', 'OVL', 'PIO RX buffer overflow / TX underflow (or RSTACT critical-section underflow).'],
        ['0x7', 'I3C_SHORT_READ_ERR', 'Target ended read early (T=0) while Regular command had SRE=1 (bit 24).'],
        ['0x8', 'HC_ABORTED', 'Aborted by host software (HC_CONTROL.ABORT / PIO_CONTROL.ABORT / RH_CONTROL.ABORT) or internal error.'],
        ['0x9', 'BUS_ABORTED / I2C_WR_NACK', 'I2C write data byte NACKed, or I3C target aborted write (HDR-DDR/BT).'],
        ['0xA', 'NOT_SUPPORTED', 'Unsupported descriptor field, DTT, or Internal Control MIPI_CMD.'],
        ['0xC / 0xD', 'TYPE_SPECIFIC', 'Handoff: 0xC GETACCCR_PARITY, 0xD GETACCCR_DYNADDR. DBR: 0xC SECONDARY_ROLE, 0xD REQUEST_SENT.'],
      ].map(([a, b, c]) => `<tr><td class="mono">${a}</td><td class="mono"><b>${b}</b></td><td>${c}</td></tr>`).join('')}
    </table>
    <p>On any non-zero <code>ERR_STATUS</code>, HCI halts the PIO queue (<code>HC_CONTROL.RESUME</code> reads <code>1</code> = SUSPENDED) or stops the faulting DMA Ring Bundle (<code>RH_CONTROL.RS = 0</code>) until software flushes stale data and writes <code>RESUME = 1</code> ${H12('§6.13')}.</p>`;

    const upd = () => {
      const m = $('#recMode', el).value;
      const f = m === 'ce2'
        ? i3c.ce2RecoveryFrame()
        : m === 'rst_b'
          ? i3c.targetResetFrame({ rstactDb: 0x01 })
          : i3c.targetResetFrame({ rstactDb: 0x02, directAddr: 0x30 });
      renderWave($('#wRec', el), f, { W: 22 });

      const rb = parseNum($('#rtByte', el).value) & 0xff;
      let txt;
      if (rb === 0x00 || rb === 0x80) txt = '1 ms max reset recovery time (count = 0 always encodes 1 ms regardless of unit bit 7).';
      else if (rb === 0xff) txt = 'Indeterminate reset duration (0xFF) — wait for target Hot-Join or IBI announcement.';
      else {
        const unit = (rb >> 7) & 1;
        const cnt = rb & 0x7f;
        txt = unit ? `${cnt} × 1 s = ${cnt} s maximum reset recovery time` : `${cnt} × 10 ms = ${cnt * 10} ms maximum reset recovery time`;
      }
      $('#rtInfo', el).innerHTML = `<span class="mono">RSTACT Reset Time Byte <b>${i3c.hex(rb)}</b> (unit bit[7]=${(rb >> 7) & 1}, count[6:0]=${rb & 0x7f}) → <b>${txt}</b></span> ${B12('§4.3.7.3.23')}`;
    };
    el.querySelectorAll('input,select').forEach((x) => { x.oninput = upd; });
    upd();
  },
};

export const PROTOCOL = [daa, ccc, ibi, hdr, errors];
