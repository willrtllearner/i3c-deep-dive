import { V, B12, H12, RTLB, D, $, parseNum, parseBytes, esc } from '../lib/ui.js';
import * as i3c from '../lib/i3c.js';
import { renderWave } from '../lib/wave.js';

const intro = {
  id: 'intro',
  title: 'Start here · Platform guide',
  lede: 'A complete interactive course, simulator workbench, verified SystemVerilog RTL reference, and section-by-section companion to MIPI I3C Basic v1.2 and MIPI I3C HCI v1.2.',
  xrefs: [
    { kind: 'spec', label: 'Spec Map (635/635 sections)', href: '#coverage' },
    { kind: 'spec', label: 'Basic v1.2 Book (B0–B22)', href: '#b-front' },
    { kind: 'spec', label: 'HCI v1.2 Book (H1–H12)', href: '#h-overview' },
    { kind: 'rtl', label: 'Non-HCI RTL & Labs 01–07', href: '#rtl-arch' },
    { kind: 'rtl', label: 'HCI v1.2 RTL & Labs 08–12', href: '#hci-rtl' },
  ],
  render(el) {
    el.innerHTML = `
    <div class="grid4">
      <div class="stat-card">
        <div class="stat-k">Spec Coverage</div>
        <div class="stat-v">635 / 635</div>
        <div class="stat-s">328 Basic v1.2 + 307 HCI v1.2 sections</div>
      </div>
      <div class="stat-card">
        <div class="stat-k">Interactive Workbenches</div>
        <div class="stat-v">18+ Tools</div>
        <div class="stat-s">Waveforms, DAA, IBI, DDR, DMA rings, descriptors</div>
      </div>
      <div class="stat-card">
        <div class="stat-k">Verified RTL</div>
        <div class="stat-v">14 Modules</div>
        <div class="stat-s">Non-HCI bus core + APB4 HCI v1.2 PIO controller</div>
      </div>
      <div class="stat-card">
        <div class="stat-k">Graded Labs</div>
        <div class="stat-v">12 Labs</div>
        <div class="stat-s">55 system tests + unit suites on async clocks</div>
      </div>
    </div>

    <h2>How to navigate the platform</h2>
    <div class="grid2">
      <div class="card">
        <b>1 · Interactive Course &amp; Simulators (current track)</b>
        <p>Hands-on lessons crafted directly from <b>MIPI I3C Basic v1.2</b> (non-HCI bus protocol) and <b>MIPI I3C HCI v1.2</b> (standard host controller interface). Every lesson connects bit-level physics and waveforms to real SystemVerilog RTL and driver behavior.</p>
        <p class="muted">Use the top bar or sidebar tabs to switch tracks anytime, or press <kbd class="kbd">/</kbd> (<kbd class="kbd">⌘K</kbd>) to search across all lessons, 635 spec sections, CCCs, and registers.</p>
      </div>
      <div class="card">
        <b>2 · Complete v1.2 Specification Books</b>
        <p>Need every clause, edge case, and bit table in specification order? Switch to <a href="#b-front"><b>Basic v1.2 Book (B0–B22)</b></a> or <a href="#h-overview"><b>HCI v1.2 Book (H1–H12)</b></a>, or open the <a href="#coverage"><b>Spec Coverage Map</b></a> to jump straight to any section number (e.g. <code>§4.3.8.1.1</code> or <code>§6.9.5</code>).</p>
        <p class="muted">Every interactive lesson also has <b>Related</b> chips at the top linking straight to its normative textbook chapters and RTL modules.</p>
      </div>
    </div>

    <h2>Provenance badges</h2>
    <div class="callout">
      <b>Every technical claim carries an explicit verification tag</b>
      <ul>
        <li>${B12('§4.3')} Verified against <b>MIPI I3C Basic Specification v1.2</b> (all 328 sections documented in chapters B0–B22).</li>
        <li>${H12('§6–§9')} Verified against <b>MIPI I3C Host Controller Interface (HCI) Specification v1.2</b> (all 307 sections in chapters H1–H12).</li>
        <li>${RTLB('rtl/')} Implemented and verified in this repository's SystemVerilog RTL and cocotb testbench (4 asynchronous target clocks + pin-level contention/parity monitor).</li>
        <li>${V('Linux v6.8')} Cross-checked against Linux kernel <code>drivers/i3c/</code> and <code>mipi-i3c-hci</code> driver sources.</li>
        <li>${D()} Engineering design advice for RTL and firmware architects (not a normative spec mandate).</li>
      </ul>
    </div>

    <h2>Recommended learning path</h2>
    <div class="grid2">
      <div class="card">
        <b>Track A · Foundations (Basic v1.2 §3–§4.3.3, §4.3.11, §5)</b>
        <p>Open-drain vs push-pull electricals, pull-up sizing &amp; F010 1.0 V profile, spike-filter wake (<code>tHIGH_INIT</code>), framing conditions, F009 clock stalling, SDR T-bit &amp; overlap handoffs, v1.2 address map, PID/BCR/DCR/LVR/GETCAPS.</p>
        <a href="#bus" class="btn ghost sm">Begin Foundations ▶</a>
      </div>
      <div class="card">
        <b>Track B · Protocol in Depth (Basic v1.2 §4.3.4–§4.3.10, §6)</b>
        <p>ENTDAA &amp; Group Addressing (<code>SETGRPA</code>), full v1.2 CCC catalog with Defining Bytes, IBI/MDB groups, Secondary Controller 7-step handoff, Async Mode 0 timestamps, HDR-DDR CRC-5 &amp; HDR-BT/Multi-Lane, TE0–TE6/CE0–CE3 &amp; 14-edge Target Reset.</p>
        <a href="#daa" class="btn ghost sm">Explore Protocol ▶</a>
      </div>
      <div class="card">
        <b>Track C · Non-HCI RTL Design &amp; Labs 01–07</b>
        <p>Build a complete custom I3C v1.2 controller and target from scratch: 2-flop sync + glitch filter, coincident-edge safe S/P/Exit/Reset detectors, break-before-make &amp; <code>early=1</code> overlap bit engine, wired-AND arbiter, target CCC block, and 32-test cocotb bench.</p>
        <a href="#rtl-arch" class="btn ghost sm">Study Non-HCI RTL ▶</a>
      </div>
      <div class="card">
        <b>Track D · MIPI I3C HCI v1.2 &amp; Labs 08–12</b>
        <p>Standardize the software boundary: section offsets &amp; Extended Capabilities, all 5 command descriptors (including <code>DTT 5–7</code> &amp; <code>MIPI_CMD 0x0–0xD</code>), DAT/DCT/Response/5 IBI status types, PIO queues, 3-pointer DMA Ring Bundles + <code>CHUNK_COUNTER</code>, Auto-Command, IBI Credit Counting, Scheduled Commands, Standby Controller &amp; DBR.</p>
        <a href="#hci-arch" class="btn ghost sm">Master HCI v1.2 ▶</a>
      </div>
    </div>

    <h2>Non-HCI vs MIPI HCI in one view</h2>
    <div class="grid2">
      <div class="card">
        <b>Non-HCI I3C Controller / Target (Basic v1.2)</b>
        <p>Defines what happens <b>on the two physical wires</b> (<code>SCL</code>, <code>SDA</code>) and inside custom lightweight IP blocks. Vendors like Cadence, Synopsys DesignWare, and Silvaco expose custom register maps, requiring vendor-specific drivers (<code>i3c-master-cdns.c</code>, <code>dw-i3c-master.c</code>, <code>svc-i3c-master.c</code>) ${V('drivers/i3c/master')}.</p>
      </div>
      <div class="card">
        <b>MIPI I3C HCI v1.2 Host Controller</b>
        <p>Uses the <b>exact same I3C v1.2 wire engine</b> underneath, but standardizes the MMIO register map, DAT/DCT tables, PIO mailbox ports, DMA Ring Bundles, Extended Capabilities, and autonomous offloads so a single generic OS driver (<code>mipi-i3c-hci</code>) drives any compliant silicon ${H12('§1–§5')}.</p>
      </div>
    </div>`;
  },
};

const bus = {
  id: 'bus',
  title: 'Bus, roles & v1.2 electrical model',
  lede: 'Two wires, mixed I2C and I3C coexistence, open-drain vs push-pull physics, pull-up sizing, and the F010 1.0 V profile.',
  xrefs: [
    { kind: 'spec', label: 'B1 · Overview & Roles (§3–§4.2)', href: '#b-overview' },
    { kind: 'spec', label: 'B2 · Bus Config & LVR (§4.3.1)', href: '#b-config' },
    { kind: 'spec', label: 'B13 · Electrical & Timing (§4.3.11)', href: '#b-elec' },
    { kind: 'spec', label: 'B21 · Alt Electricals F010 (§6.11)', href: '#b-misc?sec=6.11' },
    { kind: 'rtl', label: 'rtl/i3c_ctrl_biteng.sv (Lab 04)', href: '#rtl-engine' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>Device roles on an I3C Basic v1.2 bus</h2>
    <table>
      <tr><th>Role</th><th>Capabilities &amp; v1.2 rules</th></tr>
      <tr><td><b>Primary / Active Controller</b></td><td>Owns the bus after reset, drives <code>SCL</code> push-pull in SDR (open-drain never occurs on <code>SCL</code>!), supplies the switchable <code>SDA</code> open-drain pull-up and weak high-keeper, assigns dynamic addresses, and arbitrates target requests ${B12('§4.3.1.1')}.</td></tr>
      <tr><td><b>Secondary Controller</b></td><td><code>BCR[7:6] = 2'b01</code>. Powers up as an I3C Target (or HCI Standby Controller), receives the bus map via <code>DEFTGTS</code> / <code>DEFGRPA</code>, requests ownership via Controller Role Request (<code>{DA, W}</code>), and accepts handoff on <code>GETACCCR</code> ${B12('§6.5')}.</td></tr>
      <tr><td><b>I3C Target (&amp; Virtual Target)</b></td><td>Receives a dynamic address via <code>ENTDAA</code> / <code>SETDASA</code> / <code>SETAASA</code>, responds to SDR/HDR frames and CCCs, and raises IBIs if <code>BCR[1]=1</code>. If <code>BCR[4]=1</code>, exposes Virtual Targets or bridged devices queried via <code>GETCAPS(VTCAPS 0x93)</code> ${B12('§5.1.1')}.</td></tr>
      <tr><td><b>Legacy I2C Target (3 categories)</b></td><td>Static address only, declared in software's <b>LVR</b> (Legacy Virtual Register):<br>
        • <b>Index 0</b> (<code>LVR[7:5]=000</code>): has 50 ns spike filter → full 12.5 MHz SDR &amp; HDR allowed if <code>tDIG_H_MIXED</code> kept in 32–45 ns.<br>
        • <b>Index 1</b> (<code>001</code>): no filter, but tolerates max I3C <code>fSCL</code>.<br>
        • <b>Index 2</b> (<code>010</code>): no filter, cannot tolerate fast <code>fSCL</code> → throttles entire bus to Fm/Fm+; HDR forbidden ${B12('§4.3.1.2')}.</td></tr>
    </table>

    <h2>Open-drain vs push-pull on SDA</h2>
    <div class="grid2">
      <div class="card">
        <b>Open-drain (OD) — arbitration-safe</b>
        <p>Pads only pull <b>low</b>; a logical <code>1</code> is released so the Active Controller's pull-up raises <code>SDA</code>. Multiple transmitters can overlap safely in wired-AND (<code>0</code> always wins), enabling collision-free IBI and 64-bit ENTDAA arbitration.</p>
        <p><b>Used for:</b> the arbitrable address header after <code>START</code>, all <code>ACK/NACK</code> bits, the 64-bit ENTDAA ID <i>and</i> the 7-bit assigned dynamic address + PAR bit, HDR-DDR <code>PRE0</code> flow-control votes, and legacy I2C bytes ${B12('§4.3.2, §4.3.4.2')}.</p>
      </div>
      <div class="card">
        <b>Push-pull (PP) — high speed, low energy</b>
        <p>A single active driver slews <code>SDA</code> cleanly both high and low across ≤ 50 pF, reaching <b>12.5 MHz</b> sustained (<b>12.9 MHz</b> short-burst max) with fast edges and no static pull-up current during highs ${B12('§4.3.11.2')}.</p>
        <p><b>Used for:</b> SDR write/read data bytes, write parity and read end-of-data T-bits, target address headers after Repeated START (<code>Sr</code>), and HDR-DDR / HDR-BT payloads. <b>Switch the OD pull-up off during PP</b> so drivers don't fight it.</p>
      </div>
    </div>

    <div class="callout">
      <b>The spike-filter wake handshake (<code>tHIGH_INIT ≥ 200 ns</code>)</b> ${B12('§4.3.2.1.1, Table 49')}
      Legacy I2C devices ignore I3C push-pull traffic because mixed-bus <code>SCL</code> high pulses are kept ≤ 41 ns at the driver (32–45 ns at receivers) — shorter than I2C's 50 ns spike filter. However, dual-mode I3C targets that boot with their 50 ns filter enabled would also miss fast <code>7E</code> pulses! Therefore, the <b>very first <code>START + 7E/W</code> broadcast header</b> after power-up must hold <code>SCL</code> high for <code>tHIGH_INIT ≥ 200 ns</code> so every I3C target sees <code>7E/W</code>, ACKs it, and switches its spike filter off.
    </div>

    <h2>DC electrical profiles &amp; interactive pull-up calculator</h2>
    <p>Standard I3C Basic v1.2 characterises <b>1.2 V, 1.8 V, and 3.3 V</b> nominal rails at <b>≤ 50 pF</b> bus capacitance (with tight pin-capacitance mismatch limits: ≤ 1.5 pF for ≤ 5 pF pins, ≤ 3 pF otherwise, so <code>SCL</code> and <code>SDA</code> RC delays track within the 3 ns <code>tSU_PP</code> budget). Optional feature <b>F010</b> adds a <b>1.0 V nominal (0.95–1.05 V), 100 pF</b> profile (<code>IOL = 4 mA</code> at <code>VOL ≤ 0.30 V</code>) used on DDR5 SPD sidebands ${B12('§4.3.11.1, §6.11')}.</p>

    <div class="card">
      <b>Open-drain pull-up resistor (<code>R<sub>p</sub></code>) sizing calculator</b> ${B12('§4.3.11.1.1')}
      <div class="row">
        <div><label>Profile preset</label><select id="rpPre">
          <option value="1.8,0.27,3,50,120">1.8 V Standard (50 pF, 3 mA)</option>
          <option value="1.2,0.18,2,50,120">1.2 V Low-Voltage (50 pF, 2 mA)</option>
          <option value="3.3,0.27,3,50,120">3.3 V Legacy-Mixed (50 pF, 3 mA)</option>
          <option value="1.0,0.30,4,100,120">1.0 V F010 DDR5 SPD (100 pF, 4 mA)</option>
        </select></div>
        <div><label>V<sub>DD</sub> (V)</label><input id="rpVdd" class="mono" size="5" value="1.8"></div>
        <div><label>V<sub>OL max</sub> (V)</label><input id="rpVol" class="mono" size="5" value="0.27"></div>
        <div><label>I<sub>OL min</sub> (mA)</label><input id="rpIol" class="mono" size="5" value="3"></div>
        <div><label>C<sub>bus</sub> (pF)</label><input id="rpCb" class="mono" size="5" value="50"></div>
        <div><label>Max rise t<sub>r</sub> (ns, 0.3→0.7 V<sub>DD</sub>)</label><input id="rpTr" class="mono" size="5" value="120"></div>
      </div>
      <div id="rpOut" class="fieldinfo"></div>
    </div>

    <h2>Interactive: watch SDA drive mode &amp; ownership change</h2>
    <p>Compare a private write preceded by an open-drain <code>7E/W</code> broadcast header (allowing targets to arbitrate an IBI, then switching to push-pull after <code>Sr</code>) vs a direct <code>START + addr/W</code> (where the target header itself must stay open-drain).</p>
    <div class="row">
      <div><label>Header mode</label><select id="m">
        <option value="1">S → 7E/W (OD) → Sr → addr/W (PP) [IBA_INCLUDE=1]</option>
        <option value="0">S → addr/W (OD) [IBA_INCLUDE=0]</option>
      </select></div>
    </div>
    <div class="wave-wrap" id="w"></div>`;

    const calcRp = () => {
      const vdd = parseFloat($('#rpVdd', el).value) || 1.8;
      const vol = parseFloat($('#rpVol', el).value) || 0.27;
      const iol = parseFloat($('#rpIol', el).value) || 3;
      const cb = parseFloat($('#rpCb', el).value) || 50;
      const tr = parseFloat($('#rpTr', el).value) || 120;
      const rpMin = ((vdd - vol) / (iol * 1e-3));
      const rpMax = (tr * 1e-9) / (0.8473 * cb * 1e-12);
      const ok = rpMax >= rpMin;
      $('#rpOut', el).innerHTML = `
        <span class="mono"><b>R<sub>p,min</sub></b> = (V<sub>DD</sub> − V<sub>OL</sub>) / I<sub>OL</sub> = <b>${Math.round(rpMin)} Ω</b></span> &nbsp;·&nbsp;
        <span class="mono"><b>R<sub>p,max</sub></b> = t<sub>r</sub> / (0.8473 · C<sub>b</sub>) = <b>${(rpMax / 1000).toFixed(2)} kΩ</b> (${Math.round(rpMax)} Ω)</span><br>
        ${ok
          ? `<span class="ok">✓ Valid pull-up window: choose R<sub>p</sub> between <b>${Math.round(rpMin)} Ω</b> and <b>${Math.round(rpMax)} Ω</b> (size pad sink current ≈ 2× continuous I<sub>OL</sub> = ${(2 * iol).toFixed(1)} mA peak).</span>`
          : `<span class="bad">✗ Window closed (R<sub>p,max</sub> &lt; R<sub>p,min</sub>): reduce bus capacitance C<sub>b</sub>, allow longer open-drain t<sub>LOW_OD</sub>, or increase driver I<sub>OL</sub>.</span>`}`;
    };
    $('#rpPre', el).onchange = () => {
      const [v, vo, io, cb, tr] = $('#rpPre', el).value.split(',');
      $('#rpVdd', el).value = v; $('#rpVol', el).value = vo; $('#rpIol', el).value = io; $('#rpCb', el).value = cb; $('#rpTr', el).value = tr;
      calcRp();
    };
    ['#rpVdd', '#rpVol', '#rpIol', '#rpCb', '#rpTr'].forEach((id) => { $(id, el).oninput = calcRp; });
    calcRp();

    const draw = () => renderWave($('#w', el), i3c.privateWrite(0x30, [0xa5], { broadcastFirst: $('#m', el).value === '1' }));
    $('#m', el).onchange = draw;
    draw();
  },
};

const conditions = {
  id: 'conditions',
  title: 'Bus conditions, F009 stalling & timing',
  lede: 'START/Sr/STOP detection, Bus Free / Available / Idle timers, ENTAS0–3, legal controller clock-stalling points, and the read-sampling margin budget.',
  xrefs: [
    { kind: 'spec', label: 'B4 · Bus Conditions (§4.3.3)', href: '#b-cond' },
    { kind: 'spec', label: 'B13 · Timing Tables (§4.3.11.2)', href: '#b-elec?sec=4.3.11.2' },
    { kind: 'spec', label: 'B21 · F009 Clock Stalling (§6.10)', href: '#b-misc?sec=6.10' },
    { kind: 'rtl', label: 'rtl/i3c_cond_det.sv (Lab 03)', href: '#rtl-target' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>Framing conditions</h2>
    <table>
      <tr><th>Condition</th><th>Wire definition</th><th>Who drives &amp; RTL edge rule</th></tr>
      <tr><td><b>START (S)</b></td><td><code>SDA</code> falls while <code>SCL</code> is high</td><td>Active Controller (normal frame) or Target on a Bus-Available/Idle bus (IBI / CRR / Hot-Join). Oversampled RTL must check <code>sda_q &amp; ~sda &amp; scl_q &amp; scl</code> so coincident <code>SCL</code>/<code>SDA</code> edges never misfire ${RTLB('i3c_cond_det.sv')}.</td></tr>
      <tr><td><b>Repeated START (Sr)</b></td><td><code>SCL</code> low → <code>SDA</code> high → <code>SCL</code> high → <code>SDA</code> falls</td><td>Active Controller only. Chains messages (e.g. <code>7E/W → Sr → DA/R</code>, or <code>RSTACT → Reset Pattern → Sr → P</code>) without releasing bus ownership.</td></tr>
      <tr><td><b>STOP (P)</b></td><td><code>SDA</code> rises while <code>SCL</code> is high</td><td>Active Controller only (<code>~sda_q &amp; sda &amp; scl_q &amp; scl</code>).</td></tr>
    </table>
    <div class="wave-wrap" id="w1"></div>

    <h2>Three idle states after STOP &amp; ENTAS0–3</h2>
    <table>
      <tr><th>Bus state</th><th>Duration (both SCL &amp; SDA high)</th><th>What becomes legal ${B12('§4.3.3, Table 49')}</th></tr>
      <tr><td><b>Bus Free</b></td><td><code>t<sub>BUF</sub></code> (pure I3C: ≥ 38.4 ns / 0.5 µs Fm+ / 1.3 µs Fm mixed)</td><td>Active Controller may issue a new <code>START</code>.</td></tr>
      <tr><td><b>Bus Available</b></td><td><code>t<sub>AVAL</sub> ≥ 1.0 µs</code></td><td>Addressed targets with <code>ENEC</code> enabled may pull <code>SDA</code> low to initiate an <b>IBI</b> or <b>Controller Role Request</b> (and retry after a prior header arbitration loss).</td></tr>
      <tr><td><b>Bus Idle</b></td><td><code>t<sub>IDLE</sub> ≥ 200 µs</code></td><td>Newly powered or reset targets may pull <code>SDA</code> low to send a <b>Hot-Join</b> (<code>7'h02/W</code>) request.</td></tr>
    </table>
    <p>When a target pulls <code>SDA</code> low on an Available/Idle bus, the Active Controller must pull <code>SCL</code> low within <code>t<sub>CAS</sub></code>: minimum <b>38.4 ns</b>, maximum set by the active <code>ENTASx</code> state — <b>1 µs</b> (<code>ENTAS0</code>), <b>100 µs</b> (<code>ENTAS1</code>), <b>2 ms</b> (<code>ENTAS2</code>), or <b>50 ms</b> (<code>ENTAS3</code> / unconfigured default, which also sets the <b>50 ms Dead Bus Recovery</b> timeout!) ${B12('§4.3.8.1.8, Table 49')}.</p>

    <h2>Clock stretching vs F009 controller clock stalling</h2>
    <div class="grid2">
      <div class="card">
        <b>Targets NEVER stretch SCL in SDR</b>
        <p>Unlike I2C, I3C targets have no open-drain driver on <code>SCL</code> in SDR (only HDR-BT optionally allows target-driven <code>SCL</code> during reads). Slow targets pace the controller via <code>GETMXDS</code> turnaround limits, <code>SETMRL</code>/<code>SETMWL</code>, ending reads early with <code>T=0</code>, or single-retry NACK on direct GET CCCs ${B12('§4.3.7.2.3')}.</p>
      </div>
      <div class="card">
        <b>F009: Controller SDR Clock Stalling</b> ${B12('§6.10')}
        <p>An I3C Basic v1.2 controller <i>may</i> hold <code>SCL</code> low when its TX/RX FIFO stalls, but only at four legal points: up to <b>100 µs</b> at (1) ACK/NACK, (2) write parity T-bit, or (3) read T-bit; and up to <b>15 ms</b> at (4) the first assigned address bit (<code>DA[6]</code>) during ENTDAA while software computes an address.</p>
      </div>
    </div>

    <h2>Normative I3C Basic v1.2 timing parameters &amp; read-budget calculator</h2>
    <table>
      <tr><th>Parameter</th><th>I3C Basic v1.2 Value</th><th>Engineering significance</th><th>Source</th></tr>
      <tr><td><code>f<sub>SCL</sub></code> (push-pull)</td><td>0.01 – 12.5 MHz sustained (12.9 MHz peak)</td><td>HCI SDR0–4 rates: 12.5, 8, 6, 4, 2 MHz</td><td>${B12('Table 50')}</td></tr>
      <tr><td><code>t<sub>LOW_OD</sub></code></td><td>≥ 200 ns</td><td>Allows RC pull-up rise across 50 pF in open-drain headers/ACKs</td><td>${B12('Table 49')}</td></tr>
      <tr><td><code>t<sub>HIGH_INIT</sub></code></td><td>≥ 200 ns</td><td>First <code>7E/W</code> broadcast clock high so filtered targets disable 50 ns filter</td><td>${B12('Table 49')}</td></tr>
      <tr><td><code>t<sub>HIGH_MIXED</sub> / t<sub>DIG_H_MIXED</sub></code></td><td>≤ 41 ns driver / 32–45 ns receiver</td><td>Keeps legacy I2C 50 ns spike filters completely blind to I3C traffic</td><td>${B12('Table 49/50')}</td></tr>
      <tr><td><code>t<sub>LOW</sub> / t<sub>DIG_L</sub></code> (PP)</td><td>≥ 24 ns driver / ≥ 32 ns receiver</td><td>Tightest window for target read data turnaround!</td><td>${B12('Table 50')}</td></tr>
      <tr><td><code>t<sub>SCO</sub></code> (target clk-to-out)</td><td><b>≤ 20 ns</b> (classes 0..3: ≤8, ≤12, ≤15, ≤20 ns)</td><td>Targets with <code>t<sub>SCO</sub> &gt; 20 ns</code> must set <code>BCR[0]=1</code> &amp; report class <code>7</code> in <code>GETMXDS</code></td><td>${B12('Table 50, §5.1')}</td></tr>
      <tr><td><code>t<sub>SU_PP</sub> / t<sub>HD_PP</sub></code></td><td>≥ 3 ns setup; ≥ t<sub>CR/CF</sub>+3 ns ctrl hold (≥ 0 tgt)</td><td>Applies to both edges in HDR-DDR</td><td>${B12('Table 50')}</td></tr>
    </table>

    <div class="card">
      <b>Interactive SDR Read-Sampling Margin Calculator</b> ${B12('§4.3.11.2')} ${RTLB('test_read_sampling_margin')}
      <p class="muted">During reads, the controller samples <code>SDA</code> near the end of <code>SCL</code> low (on handoff bits) or high. See how <code>t<sub>LOW</sub></code> must accommodate pad/wire round-trip + target <code>t<sub>SCO</sub></code> + <code>t<sub>SU_PP</sub></code>:</p>
      <div class="row">
        <div><label>SCL low time t<sub>LOW</sub> (ns)</label><input id="tmLow" class="mono" size="5" value="40"></div>
        <div><label>Target t<sub>SCO</sub> (ns)</label><input id="tmSco" class="mono" size="5" value="20"></div>
        <div><label>Ctrl out + 2× wire + Ctrl sync (ns)</label><input id="tmSys" class="mono" size="5" value="12"></div>
        <div><label>Setup t<sub>SU_PP</sub> (ns)</label><input id="tmSu" class="mono" size="5" value="3"></div>
      </div>
      <div id="tmOut" class="fieldinfo"></div>
    </div>`;

    const f = new i3c.Frame().S().header(0x7e, 0, { note: 'Broadcast 7E' }).ack(true).Sr().header(0x30, 1, { od: false }).ack(true).rbyte(0x5a, false).P();
    renderWave($('#w1', el), f);

    const calcMargin = () => {
      const low = parseFloat($('#tmLow', el).value) || 40;
      const sco = parseFloat($('#tmSco', el).value) || 20;
      const sys = parseFloat($('#tmSys', el).value) || 12;
      const su = parseFloat($('#tmSu', el).value) || 3;
      const req = sco + sys + su;
      const slack = low - req;
      $('#tmOut', el).innerHTML = `Required low-phase turnaround = <code>t<sub>SCO</sub> (${sco}) + system/sync (${sys}) + t<sub>SU_PP</sub> (${su}) = ${req.toFixed(1)} ns</code> vs <code>t<sub>LOW</sub> = ${low.toFixed(1)} ns</code> → 
        ${slack >= 0
          ? `<span class="ok"><b>+${slack.toFixed(1)} ns slack ✓</b>${sco > 20 ? ' (Note: tSCO > 20 ns requires BCR[0]=1 and GETMXDS class 7!)' : ''}</span>`
          : `<span class="bad"><b>${slack.toFixed(1)} ns violation ✗</b> — stretch t<sub>LOW</sub> (e.g. SDR1 8 MHz or asymmetric duty cycle) or clock target SDA output stage directly from SCL!</span>`}`;
    };
    ['#tmLow', '#tmSco', '#tmSys', '#tmSu'].forEach((id) => { $(id, el).oninput = calcMargin; });
    calcMargin();
  },
};

const sdr = {
  id: 'sdr',
  title: 'SDR framing, T-bit & SDA handoffs',
  lede: '9-bit SDR byte framing, the dual-role T-bit, 7E A6 push-pull acceleration, and collision-free overlap handoffs.',
  xrefs: [
    { kind: 'spec', label: 'B3 · SDR Bus Communication (§4.3.2)', href: '#b-comm' },
    { kind: 'spec', label: 'B8 · CCC Framing (§4.3.7)', href: '#b-ccc1' },
    { kind: 'rtl', label: 'rtl/i3c_ctrl_biteng.sv (Lab 04)', href: '#rtl-engine' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>Anatomy of an I3C Basic v1.2 SDR frame</h2>
    <ol>
      <li><b>START (S) + arbitrable header:</b> 7 address bits + <code>RnW</code> driven <b>open-drain</b>. Usually <code>7E/W</code> so any target raising an IBI (<code>DA/R</code>), CRR (<code>DA/W</code>), or Hot-Join (<code>02/W</code>) wins wired-AND arbitration cleanly.</li>
      <li><b>ACK / NACK:</b> 9th header clock, open-drain (<code>0</code> = ACK, <code>1</code> = NACK).</li>
      <li><b>Repeated START (Sr) + target header (optional):</b> after <code>7E/W + ACK + Sr</code>, no target may arbitrate, so private target headers go out <b>push-pull</b> at full SDR speed ${B12('§4.3.2.2')}.</li>
      <li><b>Data bytes + T-bit:</b> 8 push-pull data bits (MSB first) + 1 push-pull <b>Transition bit (T-bit)</b> replacing I2C's per-byte open-drain ACK.</li>
      <li><b>Termination:</b> <code>Sr</code> (chain next message) or <code>P</code> (release bus).</li>
    </ol>

    <div class="callout">
      <b>v1.2 Address-planning optimization: 7E push-pull acceleration</b> ${B12('§4.3.2.2.2')}
      If the controller assigns all IBI/CRR-capable targets dynamic addresses below <code>0x40</code> (<code>A6 = 0</code>) and non-requesting targets <code>0x40–0x7B</code> (<code>A6 = 1</code>), then as soon as bit <code>A6</code> of <code>7E/W</code> samples <code>1</code> on the wire, no requester is arbitrating — the controller may legally switch the remaining 7 bits of <code>7E/W</code> from slow 200 ns open-drain to fast push-pull!
    </div>

    <h2>The T-bit &amp; v1.2 overlap handoffs</h2>
    <div class="grid2">
      <div class="card">
        <b>Write T-bit = Odd Parity</b> ${B12('§4.3.2.4')}
        <p>Driven push-pull by the controller: <code>T = ~^data[7:0]</code> so the 9 bits always contain an odd number of <code>1</code>s. No driver turnaround occurs after a write T-bit (the controller drives the next byte or <code>Sr</code>/<code>P</code> too). A mismatch triggers <b>TE1</b> (on a CCC byte) or <b>TE2</b> (on write data).</p>
      </div>
      <div class="card">
        <b>Read T-bit = End-of-Data + Abort Window</b> ${B12('§4.3.2.3.4')}
        <p>Driven by the target: <code>T = 1</code> means more bytes available; <code>T = 0</code> means last byte. When <code>T = 1</code>, the target releases <code>SDA</code> to the high-keeper at <code>SCL</code> rise so the controller can either leave <code>SDA</code> high (continue next byte) or pull <code>SDA</code> low while <code>SCL</code> is high (<code>Sr</code> or <code>P</code> controller abort).</p>
      </div>
    </div>

    <div class="callout rtl">
      <b>Four subtle SDA handoffs verified in silicon &amp; <code>rtl/</code></b> ${B12('§4.3.2.3')} ${RTLB('i3c_ctrl_biteng.sv, i3c_tgt.sv')}
      <ul>
        <li><b>Break-before-make on release:</b> whenever switching to receive/open-drain-1, drop <code>sda_oe &lt;= 0</code> immediately on <code>SCL</code> fall (wait <code>t_hold</code> only when actively driving).</li>
        <li><b>ACK → Write &amp; Read T=0 → Sr/P overlap (<code>early=1</code>):</b> controller samples <code>SDA</code> at the end of <code>SCL</code> low and overlaps driving <code>SDA=0</code> on the <code>SCL</code> rising edge before the target releases, preventing floating glitches.</li>
        <li><b>IBI ACK → MDB overlap:</b> when <code>BCR[2]=1</code>, the winning target drives <code>SDA=0</code> on the <code>SCL</code> rise of the controller's ACK clock.</li>
        <li><b>ENTDAA <code>7E/R</code> ACK (no handoff!):</b> targets drive PID[47] immediately after ACKing <code>7E/R</code>, so targets hold ACK low until <code>SCL</code> falls — releasing early on <code>SCL</code> rise creates a false <code>STOP</code>!</li>
      </ul>
    </div>

    <h2>Interactive SDR &amp; CCC frame builder</h2>
    <div class="row">
      <div><label>Transaction</label><select id="t">
        <option value="pw">Private write (I3C SDR)</option>
        <option value="pr">Private read (I3C SDR)</option>
        <option value="cb">Broadcast CCC</option>
        <option value="cdw">Direct CCC SET (write)</option>
        <option value="cdr">Direct CCC GET (read)</option>
        <option value="i2c">Legacy I2C write (all OD)</option>
      </select></div>
      <div><label>Target address</label><input id="a" class="mono" size="6" value="0x30"></div>
      <div><label>CCC code</label><input id="c" class="mono" size="6" value="0x95"></div>
      <div><label>Defining Byte (opt.)</label><input id="db" class="mono" size="6" placeholder="e.g. 0x00"></div>
      <div><label>Data bytes</label><input id="d" class="mono" size="16" value="0x09 0xE2"></div>
      <div><label><input type="checkbox" id="b" checked> 7E header first</label></div>
    </div>
    <div class="wave-wrap" id="w"></div>
    <div id="notes" class="card"></div>`;

    const notes = {
      pw: 'Each write byte is followed by an odd-parity T-bit. Try 0x00 (popcount 0 → T=1) vs 0x01 (popcount 1 → T=0).',
      pr: 'Each read byte is followed by the target\'s end-of-data T-bit: T=1 on every byte except the final byte (T=0).',
      i2c: 'Legacy I2C transfer: open-drain at 400 kHz / 1 MHz throughout, 9th bit is receiver ACK (0), never prefixed with 7E.',
      cb: 'Broadcast CCC (bit 7 = 0): S → 7E/W → CCC+T → [optional Defining Byte+T] → payload bytes → P.',
      cdw: 'Direct SET CCC (bit 7 = 1): S → 7E/W → CCC+T → [Defining Byte+T before Sr!] → Sr → DA/W (PP) → data → P.',
      cdr: 'Direct GET CCC (bit 7 = 1): Defining Byte (if used, e.g. GETCAPS DB 0x5A or GETSTATUS DB 0x91) goes BEFORE Sr; target returns read bytes + T-bits after Sr + DA/R.',
    };
    const draw = () => {
      const t = $('#t', el).value;
      const a = parseNum($('#a', el).value) & 0x7f;
      const c = parseNum($('#c', el).value) & 0xff;
      const dbRaw = $('#db', el).value.trim();
      const defByte = dbRaw ? (parseNum(dbRaw) & 0xff) : undefined;
      const d = parseBytes($('#d', el).value);
      const b = $('#b', el).checked;
      let f;
      if (t === 'pw') f = i3c.privateWrite(a, d, { broadcastFirst: b });
      else if (t === 'pr') f = i3c.privateRead(a, d.length ? d : [0], { broadcastFirst: b });
      else if (t === 'i2c') f = i3c.i2cWrite(a, d);
      else if (t === 'cb') f = i3c.cccBroadcast(c & 0x7f, d, { defByte });
      else if (t === 'cdw') f = i3c.cccDirect(c | 0x80, a, 0, d, { defByte });
      else f = i3c.cccDirect(c | 0x80, a, 1, d.length ? d : [0], { defByte });
      renderWave($('#w', el), f);
      const par = d.map((x) => `${i3c.hex(x)} → ${i3c.popcount(x)} ones → odd-parity T=${i3c.oddParity(x)}`).join(' &nbsp;|&nbsp; ');
      const info = i3c.addressInfoV12(a);
      $('#notes', el).innerHTML = `<b>Frame notes</b><p>${notes[t]}</p>
        ${(t === 'pw' || t === 'cb' || t === 'cdw') && d.length ? `<p class="mono">${par}</p>` : ''}
        ${info.status !== 'free' && t !== 'i2c' ? `<p class="${info.status === 'forbidden' ? 'bad' : 'warnc'}">Address ${i3c.hex(a)} (${esc(info.tier)}): ${esc(info.reason)}</p>` : ''}`;
    };
    el.querySelectorAll('input,select').forEach((x) => { x.oninput = draw; });
    draw();
  },
};

const addressing = {
  id: 'addressing',
  title: 'v1.2 Address map, PID, BCR, LVR & GETCAPS',
  lede: 'Every 7-bit address classified per Basic v1.2 §4.3.2.2.5, plus interactive decoders for 48-bit PID, BCR, legacy I2C LVR, and GETCAP1–4.',
  xrefs: [
    { kind: 'spec', label: 'B2 · BCR / DCR / LVR (§4.3.1.3)', href: '#b-config' },
    { kind: 'spec', label: 'B3 · Restricted Addresses (§4.3.2.2.5)', href: '#b-comm?sec=4.3.2.2.5' },
    { kind: 'spec', label: 'B14 · Assigned Values & GETCAPS (§5)', href: '#b-values' },
    { kind: 'rtl', label: 'rtl/i3c_pkg.sv (Lab 01)', href: '#rtl-arch' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>Interactive 7-bit I3C Basic v1.2 address map (<code>0x00–0x7F</code>)</h2>
    <p>Click any cell in the 128-address map or type an address below. Notice the seven forbidden <b>Hamming-distance-1 neighbors of <code>0x7E</code></b> (<code>0x3E, 0x5E, 0x6E, 0x76, 0x7A, 0x7C, 0x7F</code>): if a single bit flips on <code>7E/W</code>, targets must never confuse a corrupted broadcast (possibly <code>ENTHDRx</code>!) with a private write, so seeing any of those with <code>W</code> triggers <b>Target Error TE0</b> ${B12('§4.3.2.2.5, §4.3.8.1.1')}.</p>
    <div class="card">
      <div class="row">
        <div><label>Inspect 7-bit address</label><input id="ad" class="mono" size="6" value="0x3E"></div>
        <div id="adr" style="flex:1"></div>
      </div>
      <div id="amap" style="display:grid;grid-template-columns:repeat(16,minmax(0,1fr));gap:3px;margin-top:10px;font:500 11px/1.7 var(--mono);text-align:center"></div>
    </div>

    <h2>64-bit ENTDAA identity &amp; capability register decoders</h2>
    <div class="grid2">
      <div class="card">
        <b>48-bit Provisioned ID (PID) decoder</b> ${B12('§4.3.4.1')}
        <div class="row"><div><label>PID (48-bit hex)</label><input id="pid" class="mono" size="18" value="0x04CC_0001_1000"></div></div>
        <div id="pidr"></div>
      </div>
      <div class="card">
        <b>Bus Characteristics Register (BCR)</b> ${B12('§5.1.1')}
        <div class="row"><div><label>BCR (8-bit hex)</label><input id="bcr" class="mono" size="6" value="0x37"></div></div>
        <div id="bcrr"></div>
      </div>
      <div class="card">
        <b>Legacy Virtual Register (LVR — I2C devices in DEFTGTS)</b> ${B12('§4.3.1.3.3')}
        <div class="row"><div><label>LVR (8-bit hex)</label><input id="lvr" class="mono" size="6" value="0x01"></div></div>
        <div id="lvrr"></div>
      </div>
      <div class="card">
        <b>GETCAPS Format 1 (<code>GETCAP1–4</code>) decoder</b> ${B12('§5.4')}
        <div class="row"><div><label>1–4 bytes (hex)</label><input id="caps" class="mono" size="18" value="0x09 0xE2 0xD9 0x09"></div></div>
        <div id="capsr"></div>
      </div>
    </div>`;

    const mapHost = $('#amap', el);
    for (let a = 0; a < 128; a++) {
      const inf = i3c.addressInfoV12(a);
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.dataset.a = a;
      const bg = inf.status === 'forbidden'
        ? 'color-mix(in srgb, var(--bad) 18%, var(--panel))'
        : inf.status === 'conditional'
          ? 'color-mix(in srgb, var(--warn) 18%, var(--panel))'
          : a <= 0x3f
            ? 'color-mix(in srgb, var(--ok) 15%, var(--panel))'
            : 'var(--panel-subtle)';
      cell.style.cssText = `border:1px solid var(--line);border-radius:4px;padding:2px 0;background:${bg};color:var(--ink);cursor:pointer;font:inherit`;
      cell.textContent = a.toString(16).toUpperCase().padStart(2, '0');
      cell.title = `0x${cell.textContent}: ${inf.tier}`;
      cell.onclick = () => { $('#ad', el).value = i3c.hex(a); upd(); };
      mapHost.appendChild(cell);
    }

    const tbl = (rows) => `<table><thead><tr><th>Bits</th><th>Field</th><th>Val</th><th>Meaning</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="mono">${r.bits}</td><td>${r.name}</td><td class="mono">${r.val}</td><td>${r.text}</td></tr>`).join('')}</tbody></table>`;

    const upd = () => {
      const a = parseNum($('#ad', el).value);
      if (!Number.isNaN(a) && a >= 0 && a <= 0x7f) {
        const inf = i3c.addressInfoV12(a);
        const cls = inf.status === 'forbidden' ? 'bad' : inf.status === 'conditional' ? 'warnc' : 'ok';
        $('#adr', el).innerHTML = `<span class="${cls}"><b>${i3c.hex(a)} (${i3c.bin(a, 7)}) · ${esc(inf.tier)}</b></span> — ${esc(inf.reason)} ${inf.status !== 'forbidden' ? `<span class="mono">(DAA odd PAR = ${i3c.oddParity(a)})</span>` : ''}`;
      } else {
        $('#adr', el).innerHTML = '<span class="bad">Enter a 7-bit address (0x00–0x7F)</span>';
      }
      try {
        $('#pidr', el).innerHTML = tbl(i3c.decodePID(BigInt('0x' + $('#pid', el).value.replace(/^0x/i, '').replace(/[_\s]/g, '')) & ((1n << 48n) - 1n)));
      } catch {
        $('#pidr', el).innerHTML = '<p class="bad">Enter a valid 48-bit hex value</p>';
      }
      const b = parseNum($('#bcr', el).value);
      $('#bcrr', el).innerHTML = Number.isNaN(b) ? '' : tbl(i3c.decodeBCR(b & 0xff));
      const lv = parseNum($('#lvr', el).value);
      $('#lvrr', el).innerHTML = Number.isNaN(lv) ? '' : tbl(i3c.decodeLVR(lv & 0xff));
      const cp = parseBytes($('#caps', el).value);
      $('#capsr', el).innerHTML = cp.length ? tbl(i3c.decodeGETCAPS(cp)) : '';
    };
    el.querySelectorAll('input').forEach((x) => { x.oninput = upd; });
    upd();
  },
};

export const FOUNDATIONS = [intro, bus, conditions, sdr, addressing];
