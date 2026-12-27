import { V, B12, RTLB, D, $, esc } from '../lib/ui.js';
import * as i3c from '../lib/i3c.js';
import { renderWave } from '../lib/wave.js';

const code = (s) => `<pre><code>${esc(s.trim())}</code></pre>`;

const arch = {
  id: 'rtl-arch',
  title: 'Non-HCI controller architecture & clocking',
  lede: 'How the verified 8-module non-HCI I3C v1.2 RTL in rtl/ is partitioned, why SCL is always generated as data, and how to close mixed-bus and read-sampling timing.',
  xrefs: [
    { kind: 'spec', label: 'B13 · Timing Budgets (§4.3.11.2)', href: '#b-elec?sec=4.3.11.2' },
    { kind: 'spec', label: 'B22 · Reference Controller FSMs (Annex E)', href: '#b-annex' },
    { kind: 'tool', label: 'HCI v1.2 Wrapper (i3c_hci.sv)', href: '#hci-rtl' },
  ],
  render(el) {
    el.innerHTML = `
    <div class="callout">
      <b>Grounded in working, regression-tested SystemVerilog</b> ${RTLB('rtl/i3c_*.sv · 32 system tests')}
      Every module discussed in this track exists in <code>rtl/</code>, runs against four asynchronous targets on independent clocks in <code>tb/tb_top.sv</code>, and serves as the exact bus engine underneath the MIPI I3C HCI v1.2 controller (<code>rtl/i3c_hci.sv</code>).
    </div>

    <h2>Module hierarchy in <code>rtl/</code></h2>
    <div class="blocks" style="grid-template-columns: 1fr 34px 1fr 34px 1fr; align-items:center">
      <div class="blk"><b>Command / HCI Front End</b>Custom register/FIFO host <i>or</i> <code>i3c_hci_exec</code> descriptor executor (<code>cmd_toc</code>, <code>cmd_dbp</code>, <code>cmd_daa_max</code>)</div>
      <div class="arrow">⇄</div>
      <div class="blk"><b><code>i3c_ctrl.sv</code> (26-state FSM)</b>Frame sequencer: 7E/direct headers, CCCs + Defining Bytes, ENTDAA loop, IBI/HJ/CRR arbitration, CE2 &amp; RSTACT</div>
      <div class="arrow">⇄</div>
      <div class="blk"><b><code>i3c_ctrl_biteng.sv</code> (Lab 04)</b>Counter-driven <code>SCL</code>, break-before-make &amp; <code>early=1</code> overlap <code>SDA</code>, CE1 monitor, Exit &amp; 14-edge Reset patterns</div>
    </div>
    <div class="arrow">⇅</div>
    <div class="blocks" style="grid-template-columns: 1fr 1fr">
      <div class="blk p"><b>4-State <code>tri1</code> Bus + <code>i3c_sync.sv</code> (Lab 02)</b><code>sda_o / sda_oe / sda_i</code>, switchable OD pull-up, 2-flop synchronizer + digital glitch filter</div>
      <div class="blk t"><b><code>i3c_tgt.sv</code> + <code>i3c_tgt_ccc.sv</code> + <code>i3c_cond_det.sv</code> + <code>i3c_od_arb.sv</code></b>Complete v1.2 target (Labs 03, 05, 06, 07): S/Sr/P/Exit/Reset detector, 64b/8b wired-AND arbiter, TE0–TE5, CCCs</div>
    </div>

    <h2>Strict layering contract</h2>
    <table>
      <tr><th>Module</th><th>Owns</th><th>Isolated from</th></tr>
      <tr><td class="mono">i3c_pkg.sv (Lab 01)</td><td>Odd parity (<code>~^d</code>), <code>addr_reserved()</code> (0x00–0x07, 0x7E &amp; 7 Hamming-1 TE0 neighbors), opcodes &amp; HCI-aligned <code>ST_*</code> codes</td><td>Clocks, state machines</td></tr>
      <tr><td class="mono">i3c_ctrl_biteng.sv (Lab 04)</td><td><code>SCL</code> high/low cycle counters, OD vs PP pad drive, <code>early=1</code> overlap handoff, 4-fall Exit &amp; 14-edge Reset waveforms</td><td>Bytes, addresses, CCC meanings</td></tr>
      <tr><td class="mono">i3c_ctrl.sv</td><td>26-state protocol FSM: headers, ACK/NACK retries, T-bits, 64-bit ENTDAA rounds, IBI/HJ service, <code>cmd_toc=0</code> frame holding</td><td>APB/AXI bus registers, descriptor layouts</td></tr>
      <tr><td class="mono">i3c_hci.sv + i3c_hci_exec.sv</td><td>MIPI HCI v1.2 registers, PIO queues, DAT/DCT tables, WROC/halt/abort rules (Labs 08–12)</td><td>Pin-level setup/hold timing</td></tr>
    </table>

    <h2>Clocking &amp; interactive cycle-count register calculator</h2>
    <ul>
      <li><b>Never use <code>SCL</code> as an internal clock in the controller:</b> run on a single synchronous system clock (<code>clk</code>) and generate <code>scl_o</code> from programmable high/low cycle counters.</li>
      <li><b>Why separate <code>t_pp_low</code> and <code>t_pp_high</code> matter:</b> on a mixed bus with 50 ns spike-filtered I2C targets, <code>SCL</code> high must stay ≤ <b>41 ns</b> at the driver (<code>t<sub>DIG_H_MIXED</sub></code> 32–45 ns at receivers) while <code>t<sub>pp_low</sub></code> stretches to meet the 80 ns period (12.5 MHz) and give targets room for <b><code>t<sub>SCO</sub> ≤ 20 ns</code></b> ${B12('Table 50')}.</li>
      <li><b>Synchronizer latency lesson (<code>test_read_sampling_margin</code>):</b> <code>i3c_sync #(FILT=1)</code> adds <code>2 + FILT = 3</code> clock cycles. On an oversampled 200 MHz target (5 ns period), sync + FSM yields ~25–30 ns <code>t<sub>SCO</sub></code> — passing cleanly at 12.5 MHz (<code>t_pp_low = 40 ns</code>) and failing at 16.7 MHz (<code>30 ns</code> low). Silicon targets meet <code>t<sub>SCO</sub> ≤ 20 ns</code> by clocking their <code>SDA</code> output flop directly from <code>SCL</code> (or setting <code>BCR[0]=1</code> + <code>GETMXDS</code> class 7) ${RTLB('labs/02')}.</li>
    </ul>

    <div class="card">
      <b>Controller Timing Register Calculator (cycles @ <code>f<sub>clk</sub></code>)</b>
      <div class="row">
        <div><label>System clock f<sub>clk</sub> (MHz)</label><input id="fclk" class="mono" size="6" value="200"></div>
        <div><label>Bus composition</label><select id="bmix">
          <option value="mixed">Mixed I3C + I2C (50 ns spike filter → t_pp_high ≤ 40 ns)</option>
          <option value="pure">Pure I3C bus (50/50 duty cycle allowed)</option>
        </select></div>
        <div><label>Target SDR rate (MHz)</label><select id="fsdr">
          <option value="12.5">12.5 MHz (SDR0)</option>
          <option value="8">8.0 MHz (SDR1)</option>
          <option value="6">6.0 MHz (SDR2)</option>
          <option value="4">4.0 MHz (SDR3)</option>
        </select></div>
      </div>
      <div id="clkOut" class="fieldinfo"></div>
    </div>`;

    const calc = () => {
      const fclk = Math.max(25, parseFloat($('#fclk', el).value) || 200);
      const tck = 1000 / fclk; // ns
      const sdr = parseFloat($('#fsdr', el).value) || 12.5;
      const mixed = $('#bmix', el).value === 'mixed';
      const perCyc = Math.max(2, Math.round((1000 / sdr) / tck));
      let ppHi = mixed ? Math.max(1, Math.floor(40 / tck)) : Math.max(1, Math.round(perCyc / 2));
      if (ppHi * tck < 24) ppHi = Math.ceil(24 / tck);
      const ppLo = Math.max(Math.ceil(32 / tck), perCyc - ppHi);
      const odLo = Math.ceil(200 / tck);
      const odHi = mixed ? ppHi : Math.ceil(40 / tck);
      const tHold = Math.max(1, Math.ceil(6 / tck));
      const tAval = Math.ceil(1000 / tck);
      const tIdle = Math.ceil(200000 / tck);
      const actualMhz = (1000 / ((ppHi + ppLo) * tck)).toFixed(2);
      const hiNs = (ppHi * tck).toFixed(1);
      const loNs = (ppLo * tck).toFixed(1);
      const warn = mixed && ppHi * tck > 41
        ? `<br><span class="bad">⚠ At ${fclk} MHz (${tck.toFixed(1)} ns step), minimum ≥24 ns high pulse is ${hiNs} ns (&gt; 41 ns mixed-bus limit) — increase f<sub>clk</sub> ≥ 100 MHz!</span>`
        : '';
      $('#clkOut', el).innerHTML = `<span class="mono">T<sub>clk</sub> = ${tck.toFixed(2)} ns · Achieved f<sub>SCL</sub> = <b>${actualMhz} MHz</b> (HIGH = ${hiNs} ns, LOW = ${loNs} ns)<br>
        t_pp_high = <b>${ppHi}</b> · t_pp_low = <b>${ppLo}</b> · t_od_low = <b>${odLo}</b> (${(odLo * tck).toFixed(0)} ns) · t_od_high = <b>${odHi}</b> · t_hold = <b>${tHold}</b> · T_AVAL = <b>${tAval}</b> · T_IDLE = <b>${tIdle}</b></span>${warn}`;
    };
    el.querySelectorAll('input,select').forEach((x) => { x.oninput = calc; });
    calc();
  },
};

const engine = {
  id: 'rtl-engine',
  title: 'Bit engine & 26-state frame sequencer',
  lede: 'Real SystemVerilog patterns from i3c_ctrl_biteng.sv and i3c_ctrl.sv: break-before-make, early=1 overlap handoffs, open-drain DAA_ADDR, and live-lock breakers.',
  xrefs: [
    { kind: 'spec', label: 'B3 · Overlap Handoffs (§4.3.2.3)', href: '#b-comm?sec=4.3.2.3' },
    { kind: 'spec', label: 'B11 · Target Reset Timing (§4.3.9.3)', href: '#b-rst' },
    { kind: 'tool', label: 'Lab 01 & Lab 04', href: '#rtl-target' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>1. Package helpers: odd parity &amp; TE0-safe address filter (<code>rtl/i3c_pkg.sv</code> · Lab 01)</h2>
    ${code(`
// Odd parity for SDR write T-bit, ENTDAA 7-bit address PAR, and GETACCCR bit 0.
function automatic logic odd_parity8(input logic [7:0] d);
  return ~^d;
endfunction

function automatic logic odd_parity7(input logic [6:0] a);
  return ~^a;
endfunction

// Bans 0x00..0x07, 0x7E, and all 7 single-bit-flip neighbors of 0x7E (TE0 prevention).
function automatic logic addr_reserved(input logic [6:0] a);
  logic [6:0] x;
  x = a ^ 7'h7E;
  return (a <= 7'h07) || (x == 7'd0) || ((x & (x - 7'd1)) == 7'd0);
endfunction`)}

    <h2>2. Three silicon-critical fixes in <code>rtl/i3c_ctrl_biteng.sv</code> (Lab 04)</h2>
    <div class="grid3">
      <div class="card">
        <b>Fix 1 · Break-before-make</b>
        <p>When switching to <code>M_REL</code> or <code>M_OD</code> with <code>val=1</code>, drop <code>sda_oe &lt;= 1'b0</code> <b>immediately on the <code>SCL</code> falling edge</b>. Wait <code>t_hold</code> cycles only when actively driving <code>SDA</code>, so a fast target driving ACK or read bit 7 never collides with a lingering controller driver.</p>
      </div>
      <div class="card">
        <b>Fix 2 · Spec overlap handoff (<code>early=1</code>)</b>
        <p>On ACK→Write (§4.3.2.3.1) and Read <code>T=0</code>→<code>Sr</code>/<code>P</code> (§4.3.2.3.4), sample <code>SDA</code> at the <b>end of <code>SCL</code> low</b> and, if <code>0</code>, assert <code>sda_oe &lt;= 1, sda_o &lt;= 0</code> <b>on the <code>SCL</code> rising edge</b> — overlapping the target's low before it releases (<code>test_spec_handoff_removes_turnaround_hazard</code>).</p>
      </div>
      <div class="card">
        <b>Fix 3 · Reset Pattern 15th quiet phase</b>
        <p>In <code>OP_RSTPAT</code>, after the 14th <code>SDA</code> transition while <code>SCL=0</code>, hold one full <code>t_pp_low</code> quiet interval (≥ <code>t<sub>DIG_H</sub></code> 32 ns) before raising <code>scl_o &lt;= 1</code>; raising <code>SCL</code> on the 14th edge causes targets to count only 13 transitions!</p>
      </div>
    </div>
    ${code(`
// Inside i3c_ctrl_biteng.sv: break-before-make + early=1 overlap handoff on SCL rise
B_LOW: begin
  // Release immediately at SCL fall; wait t_hold only when driving low/PP
  if (cnt == 8'd0 && (mode == M_REL || (mode == M_OD && bit_val)))
    sda_oe <= 1'b0;
  else if (cnt == t_hold) begin
    unique case (mode)
      M_REL: sda_oe <= 1'b0;
      M_OD : begin sda_oe <= ~bit_val; sda_o <= 1'b0; end
      M_PP : begin sda_oe <= 1'b1;     sda_o <= bit_val; end
    endcase
  end
  if (cnt == lo_len - 8'd1) begin
    if (early) begin
      rx_bit <= sda_s;
      if (!sda_s) begin sda_oe <= 1'b1; sda_o <= 1'b0; end // overlap low at SCL rise!
    end
    scl_o <= 1'b1; cnt <= 8'd0; st <= B_HIGH;
  end else cnt <= cnt + 8'd1;
end`)}

    <h2>3. Key states &amp; bring-up lessons in <code>rtl/i3c_ctrl.sv</code></h2>
    <table>
      <tr><th>Sequencer state / path</th><th>SDA mode</th><th>Verified v1.2 behavior &amp; bring-up corner case ${RTLB('i3c_ctrl.sv')}</th></tr>
      <tr><td class="mono">IDLE → TSTART</td><td>M_OD (0)</td><td>Target pulls <code>SDA</code> low on Available bus: controller runs <code>OP_START</code> overlapping <code>SDA=0</code> before pulling <code>SCL=0</code> (§4.3.2.2).</td></tr>
      <tr><td class="mono">HDR (8b) → HDR_ACK</td><td>M_OD (arb)</td><td>If <code>7E/W</code> is NACKed → jumps to <code>EXIT</code> (<b>CE2 auto-recovery</b>: emits 4-fall HDR Exit + <code>STOP</code>, returns <code>ST_ADDR_HDR</code>).</td></tr>
      <tr><td class="mono">No-7E IBI collision</td><td>M_OD → M_PP</td><td>If <code>S + DA/R</code> collides with the <i>same</i> target's <code>DA/R</code> IBI, neither loses arbitration and nobody ACKs! <code>fallback</code> transitions to <code>RESUME</code> (<code>Sr + DA/R</code> push-pull) (<code>test_ibi_collides_with_no7e_read</code>).</td></tr>
      <tr><td class="mono">REQ_ACK (NACKed IBI)</td><td>M_REL → Sr</td><td>If controller NACKs an IBI while a command was interrupted (<code>retry=1</code>), it issues <code>RESUME</code> (<code>Sr</code>, unarbitrated!) instead of <code>STOP</code> so a persistent IBI cannot live-lock the queue (<code>test_ibi_nack_retry_and_disec</code>).</td></tr>
      <tr><td class="mono">ADDR_ACK (Direct GET)</td><td>M_REL (early)</td><td>On NACK during <code>K_CCC_DR</code>, <code>get_retry</code> issues <code>Sr + DA/R</code> once (§4.3.7.2.3 single-retry model).</td></tr>
      <tr><td class="mono">DAA_ID (64b) → DAA_ADDR</td><td>M_REL → <b>M_OD</b></td><td><b>Spec correction:</b> <code>DAA_ADDR</code> (7-bit DA + odd PAR) is driven <b>open-drain (<code>M_OD</code>, <code>od_timing=1</code>)</b> per Basic v1.2 §4.3.4.2 step 9! If <code>cmd_daa_max</code> reached (for HCI <code>DEV_COUNT</code>), clocks next 64-bit ID then issues <code>STOP</code> with <code>rsp_more=1</code>.</td></tr>
      <tr><td class="mono">cmd_toc = 0 (held)</td><td>Hold SCL=0</td><td>Skips <code>STOP</code> so multi-command chains (and <code>RSTACT</code> + <code>K_TGT_RESET</code> in one frame!) stay unbroken.</td></tr>
    </table>

    <h2>Sequencer states on a Direct GET CCC (<code>GETSTATUS 0x90</code>)</h2>
    <p>Trace <code>IDLE → START → HDR (7E/W, OD) → HDR_ACK → WBYTE (0x90+T, PP) → RSTART → ADDR (0x30/R, PP) → ADDR_ACK → RBYTE/RD_T ×2 → STOP</code>:</p>
    <div class="wave-wrap" id="w"></div>`;
    renderWave($('#w', el), i3c.cccDirect(0x90, 0x30, 1, [0x00, 0x20]), { W: 20 });
  },
};

const target = {
  id: 'rtl-target',
  title: 'Target RTL, CCC engine & Labs 01–07',
  lede: 'Coincident-edge-safe condition + pattern detectors, parameterized wired-AND arbiter, 3 target ACK handoffs, CCC state block, and how to run Labs 01–07.',
  xrefs: [
    { kind: 'spec', label: 'B10 · Target Errors TE0–TE5 (§4.3.8.1)', href: '#b-err' },
    { kind: 'spec', label: 'B11 · RSTACT & Escalation (§4.3.9)', href: '#b-rst' },
    { kind: 'spec', label: 'B12 · 4-Fall HDR Exit Detector (§4.3.10)', href: '#b-hdrtol' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>1. Condition, HDR Exit &amp; 14-edge Target Reset detector (<code>rtl/i3c_cond_det.sv</code> · Lab 03)</h2>
    <p>In an oversampled target, checking <code>sda_fall &amp; scl</code> naively misfires whenever synchronized <code>SCL</code> and <code>SDA</code> toggle in the same clock cycle! Requiring <b>both previous and current <code>SCL</code> high</b> eliminates false <code>START</code>/<code>STOP</code> pulses, while edge counters during <code>~scl</code> detect both mandatory special patterns ${RTLB('i3c_cond_det.sv')}:</p>
    ${code(`
wire sda_fall =  sda_q & ~sda;
wire sda_rise = ~sda_q &  sda;
wire scl_high =  scl_q &  scl;

assign start = sda_fall & scl_high;   // S or Sr: SCL stable high across SDA fall
assign stop  = sda_rise & scl_high;   // P:       SCL stable high across SDA rise

// While SCL is held low:
// - HDR Exit Pattern (§4.3.10.2): >= 4 SDA falling edges while SCL=0, qualified at SCL rise, fires on STOP.
// - Target Reset Pattern (§4.3.9.3): 14 SDA transitions (7 falls + 7 rises, ending SDA=1) while SCL=0,
//   then SCL rise -> Sr -> STOP.`)}

    <h2>2. Parameterized Open-Drain Arbiter (<code>rtl/i3c_od_arb.sv</code> · Lab 05)</h2>
    <p>One 40-line module handles <b>both</b> 64-bit ENTDAA (<code>W=64</code>, loaded with <code>{PID, BCR, DCR}</code>) and 8-bit target requests (<code>W=8</code>, loaded with <code>{dyn_addr, 1'b1}</code> for IBI or <code>{7'h02, 1'b0}</code> for Hot-Join):</p>
    ${code(`
// Drive low at SCL fall while still in contention and MSB == 0; release immediately if MSB == 1 or lost.
assign sda_oe = active && !done && !lost && !sh[W-1]; // sda_o is tied to 1'b0

always_ff @(posedge clk)
  if (load) begin sh <= data; lost <= 1'b0; cnt <= '0; done <= 1'b0; end
  else if (active && !done && scl_rise) begin
    if (sh[W-1] && !sda) lost <= 1'b1;  // released '1', sampled '0' -> lost arbitration!
    sh <= {sh[W-2:0], 1'b0};
    if (cnt == W - 1) done <= 1'b1; else cnt <= cnt + 1'b1;
  end
assign won = done && !lost;`)}

    <h2>3. Target FSM &amp; CCC traps caught during bring-up (<code>i3c_tgt.sv</code>, <code>i3c_tgt_ccc.sv</code>)</h2>
    <ul>
      <li><b>Three distinct target ACK releases:</b> (1) after ACKing <code>7E/W</code> or a private write, release on <code>scl_rise</code>; (2) after ACKing <b><code>7E/R</code> in ENTDAA</b>, hold ACK low until <b><code>scl_fall</code></b> (targets drive <code>PID[47]</code> next — releasing on <code>scl_rise</code> causes a false <code>STOP</code>!); (3) on IBI <code>S_REQ_ACK</code> with <code>BCR[2]=1</code>, overlap driving <code>SDA=0</code> at <code>scl_rise</code> (§4.3.2.3.2).</li>
      <li><b><code>lost_wait_avail</code> (§4.3.6.2):</b> a target that loses header arbitration must set <code>lost_wait_avail</code> and refrain from arbitrating on subsequent <code>START</code>s until <code>bus_avail</code> (1 µs idle) asserts.</li>
      <li><b><code>GETMRL</code> 3rd byte gated on <code>BCR[2]</code> (not <code>BCR[1]</code>!):</b> only targets with IBI <i>payload</i> (<code>BCR[2]=1</code>) return the 3rd max-IBI-payload byte (Lab 06).</li>
      <li><b><code>GETSTATUS</code> bit 5 &amp; busy immunity:</b> protocol error sits at bit 5 (self-clearing on <code>status_read</code>), and the combinational GET mux answers <code>GETSTATUS</code> even when application logic is busy.</li>
      <li><b><code>RSTACT</code> clearing &amp; 2-strike escalation:</b> <code>clr_rstact</code> fires on the first <code>SCL</code> fall after a true <code>START</code> (enforcing the same-frame rule), and two unconfigured Target Reset Patterns without an intervening <code>RSTACT</code> or <code>GETSTATUS</code> escalate <code>periph_rst → chip_rst</code>.</li>
    </ul>

    <h2>Hands-on Non-HCI Labs 01–07</h2>
    <p>Each lab in <code>labs/01..07</code> cuts out the core RTL block from the verified reference (generated via <code>tools/mklabs.py</code>) and grades your SystemVerilog with unit suites + all 32 system tests:</p>
    <table>
      <tr><th>Lab</th><th>Directory &amp; Module</th><th>What you build</th><th>Grade command</th></tr>
      <tr><td class="mono">01</td><td class="mono">labs/01_parity_and_addresses</td><td><code>odd_parity8</code>, <code>odd_parity7</code>, <code>addr_reserved</code> (TE0 Hamming-1 filter)</td><td class="mono">make lab N=01</td></tr>
      <tr><td class="mono">02</td><td class="mono">labs/02_sync_glitch_filter</td><td>2-flop <code>ASYNC_REG</code> synchronizer + <code>FILT</code>-cycle consecutive glitch filter</td><td class="mono">make lab N=02</td></tr>
      <tr><td class="mono">03</td><td class="mono">labs/03_bus_conditions</td><td>Coincident-safe S/P, <code>bus_avail</code>/<code>bus_idle</code> timers, 4-fall Exit &amp; 14-edge Reset detectors</td><td class="mono">make lab N=03</td></tr>
      <tr><td class="mono">04</td><td class="mono">labs/04_controller_bit_engine</td><td>Counter <code>SCL</code>, break-before-make, <code>early=1</code> overlap handoff, <code>OP_EXIT</code> &amp; <code>OP_RSTPAT</code></td><td class="mono">make lab N=04</td></tr>
      <tr><td class="mono">05</td><td class="mono">labs/05_od_arbitration</td><td>Parameterized wired-AND shift-and-compare engine for 64b DAA &amp; 8b IBI/HJ</td><td class="mono">make lab N=05</td></tr>
      <tr><td class="mono">06</td><td class="mono">labs/06_target_ccc_semantics</td><td>Broadcast/Direct CCC state machine, <code>GETMRL</code>/<code>GETSTATUS</code>/<code>RSTACT</code> escalation</td><td class="mono">make lab N=06</td></tr>
      <tr><td class="mono">07</td><td class="mono">labs/07_target_requests</td><td>IBI vs Hot-Join eligibility (<code>bus_avail</code> vs <code>bus_idle</code>, <code>ENEC</code>, <code>lost_wait_avail</code>)</td><td class="mono">make lab N=07</td></tr>
    </table>`;
  },
};

const verif = {
  id: 'rtl-verif',
  title: 'Verification plan & 5-clock cocotb bench',
  lede: 'How tb/ verifies the RTL across 5 mutually asynchronous clocks, 4-state tri1 contention checking, SVA properties, and Linux bus-init replay.',
  xrefs: [
    { kind: 'spec', label: 'B10 · Error Injection Matrix (Annex D)', href: '#b-annex' },
    { kind: 'tool', label: 'HCI v1.2 System Suite (23 tests)', href: '#hci-rtl' },
  ],
  render(el) {
    el.innerHTML = `
    <h2>The repository's 5-clock testbench architecture (<code>tb/</code>)</h2>
    <div class="blocks" style="grid-template-columns: repeat(4, 1fr)">
      <div class="blk"><b><code>i3c_ctrl</code> (200 MHz)</b>Reference non-HCI controller (and <code>i3c_hci</code> in <code>tb/hci/</code>)</div>
      <div class="blk p"><b>4-State <code>tri1 scl, sda</code></b>Opposing push-pull drivers produce <code>'x'</code> immediately</div>
      <div class="blk t"><b>4 Targets on 4 Async Clocks</b><code>T1</code>/<code>T2</code> differ at PID bit 12; <code>T3</code> has <code>BCR[2]=0</code> (no MDB); <code>T4</code> Hot-Joins</div>
      <div class="blk okb"><b>Pin-Level Bus Monitor</b>Independent Python monitor checks S/Sr/P, parity, contention &amp; protocol rules</div>
    </div>
    ${code(`
make test        # 32 non-HCI system tests across 5 unrelated clocks (Icarus Verilog 12 + cocotb)
make unit        # 9 per-module unit test suites (tb/unit/test_unit_01..12.py)
make hci         # 23 MIPI I3C HCI v1.2 APB4 PIO system tests`)}

    <h2>Essential SystemVerilog Assertions (SVA)</h2>
    ${code(`
// 1. Zero push-pull contention: opposing active drivers on SDA are always a bug.
a_no_contention: assert property (@(posedge clk)
  !(ctl_sda_oe && tgt_sda_oe && (ctl_sda_o != tgt_sda_o)));

// 2. In SDR mode, SDA never changes while SCL is stable high except for S, Sr, or P.
a_sda_stable_high: assert property (@(posedge clk) disable iff (hdr_mode)
  (scl && $stable(scl) && $changed(sda)) |-> (start_cond || stop_cond));

// 3. Open-drain mode never actively drives a logic '1'.
a_od_never_drives_high: assert property (@(posedge clk)
  (sda_mode == M_OD && sda_oe) |-> (sda_o == 1'b0));

// 4. Every SDR write byte carries valid odd parity on its T-bit (unless error-injected).
a_write_tbit_parity: assert property (@(posedge clk) disable iff (dbg_flip_arm)
  mon_wr_tbit_valid |-> (mon_tbit == ~^mon_byte));`)}

    <h2>Directed &amp; constrained-random test matrix (32 system tests)</h2>
    <table>
      <tr><th>Category</th><th>Verified test cases in <code>tb/test_system.py</code> &amp; <code>tb/test_timing_random.py</code></th></tr>
      <tr><td><b>SDR &amp; Handoffs</b></td><td>0/1/N-byte private writes &amp; reads, with &amp; without <code>7E</code>, target early read end (<code>T=0</code>), controller read abort at <code>T=1</code>, zero-hazard turnaround sweep across <code>t_hold</code>.</td></tr>
      <tr><td><b>Bus Init &amp; DAA</b></td><td>Linux <code>i3c_master_bus_init()</code> replay (<code>RSTDAA → DISEC → SETDASA → ENTDAA</code>), PIDs diverging at bit 12 / bit 0, <code>SETAASA</code>, <code>SETNEWDA</code>, <code>cmd_daa_max</code> partial DAA + <code>rsp_more</code>.</td></tr>
      <tr><td><b>CCCs &amp; Reset</b></td><td>Broadcast &amp; Direct <code>ENEC/DISEC</code>, <code>SETMWL/GETMWL</code>, <code>SETMRL/GETMRL</code> (2B vs 3B on <code>BCR[2]</code>), <code>GETPID/BCR/DCR/STATUS</code>, unsupported CCC NACK, same-frame <code>RSTACT</code> + 14-edge Target Reset &amp; 2-strike peripheral→chip escalation.</td></tr>
      <tr><td><b>IBI &amp; Hot-Join</b></td><td>Idle-bus IBI, IBI racing controller <code>7E</code> header, multi-target IBI arbitration, no-7E same-address read/IBI collision recovery, NACK + <code>RESUME</code> live-lock prevention, Hot-Join <code>02/W</code> → dynamic ENTDAA.</td></tr>
      <tr><td><b>Error Injection</b></td><td><code>3E/W</code> header → all targets enter <b>TE0</b> → next <code>7E</code> NACKed → controller runs <b>CE2</b> 4-fall HDR Exit recovery; <b>TE1</b> CCC parity error; <b>TE2</b> write data parity drop; <b>TE3</b> ENTDAA address parity NACK &amp; retry; <b>TE4</b> illegal DAA header.</td></tr>
      <tr><td><b>Timing &amp; Random</b></td><td><code>test_read_sampling_margin</code> (sweeping <code>t_pp_low</code> down to the <code>t<sub>SCO</sub></code> boundary) + multi-seed constrained-random transaction &amp; asynchronous IBI stress regression.</td></tr>
    </table>`;
  },
};

export const RTL = [arch, engine, target, verif];
