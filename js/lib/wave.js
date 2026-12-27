// SVG waveform renderer for Frame objects from i3c.js.
// Renders continuous SCL square-wave clock traces (with explicit rising AND falling
// vertical edges and non-overlapping SDA setup/hold timing), START/Sr/STOP,
// dual-edge HDR-DDR clocks ('ddr'), HDR Exit Pattern ('exit'), HDR Restart Pattern
// ('restart'), and 14-transition Target Reset Pattern ('rstpat'), plus live probe & zoom.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, text) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};

const DRV_CLASS = { C: 'w-ctl', T: 'w-tgt', none: 'w-pull' };
const DRV_NAME = { C: 'Controller', T: 'Target', none: 'Released (pull-up / high-keeper)' };
const TAG_NAME = {
  addr: 'Address bit', rnw: 'RnW bit', ack: 'ACK', nack: 'NACK', data: 'Write data bit',
  rdata: 'Read data bit', tbit: 'T-bit', pid: 'Provisioned ID bit', bcr: 'BCR bit',
  dcr: 'DCR bit', daddr: 'Dynamic address bit', par: 'Address parity bit',
  pre: 'HDR-DDR preamble', ddrw: 'HDR-DDR payload', ddrp: 'HDR-DDR parity', crc: 'HDR-DDR CRC-5',
  defb: 'CCC Defining Byte',
};

function slotSpan(s) {
  if (s.k === 'exit') return 3.2;
  if (s.k === 'restart') return 2.5;
  if (s.k === 'rstpat') return 6.2;
  if (s.k === 'ddr') return 1.65;
  if (s.k === 'S' || s.k === 'Sr' || s.k === 'P') return 1.2;
  return 1;
}

export function renderWave(host, frame, { W = 26, title } = {}) {
  if (!host || !frame) return;
  let curW = W;

  const paint = () => {
    host.innerHTML = '';
    const slots = frame.slots;
    const left = 46;
    const xPos = [];
    let cursor = left;
    slots.forEach((s) => {
      const w = Math.round(curW * slotSpan(s));
      xPos.push({ a: cursor, b: cursor + w, w });
      cursor += w;
    });
    const width = cursor + 24;
    const yScl = 18, ySda = 70, hi = 0, lo = 26;
    const height = 172;

    // Toolbar: live bit probe + zoom controls
    const bar = document.createElement('div');
    bar.className = 'wave-bar';
    const bitCount = slots.reduce((acc, s) => acc + (s.k === 'bit' ? 1 : s.k === 'ddr' ? 2 : 0), 0);
    const odCount = slots.reduce((acc, s) => acc + (s.k === 'bit' && s.od ? 1 : s.k === 'ddr' ? (s.od1 ? 1 : 0) + (s.od0 ? 1 : 0) : 0), 0);
    const defaultProbe = `Frame: ${slots.length} slots (${bitCount} data/hdr bits · ${odCount} OD · ${bitCount - odCount} PP) — hover or tap any cycle to inspect`;
    bar.innerHTML = `<div class="wave-probe">${defaultProbe}</div>
      <div class="wave-zoom" role="group" aria-label="Waveform zoom">
        <button type="button" data-z="${Math.max(12, Math.round(W * 0.65))}" class="${curW < W ? 'active' : ''}">Compact</button>
        <button type="button" data-z="${W}" class="${curW === W ? 'active' : ''}">1×</button>
        <button type="button" data-z="${Math.round(W * 1.4)}" class="${curW > W ? 'active' : ''}">1.4×</button>
      </div>`;
    const probe = bar.querySelector('.wave-probe');
    bar.querySelector('.wave-zoom').onclick = (e) => {
      const b = e.target.closest('button[data-z]');
      if (!b) return;
      curW = Number(b.dataset.z);
      paint();
    };
    host.appendChild(bar);

    const scroller = document.createElement('div');
    scroller.className = 'wave-scroller';

    const svg = el('svg', { width, height, class: 'wave', viewBox: `0 0 ${width} ${height}` });
    svg.appendChild(el('text', { x: 4, y: yScl + 17, class: 'w-name' }, 'SCL'));
    svg.appendChild(el('text', { x: 4, y: ySda + 17, class: 'w-name' }, 'SDA'));

    const Y = (base, v) => base + (v ? hi : lo);
    let sclPrev = slots.length && (slots[0].k === 'exit' || slots[0].k === 'rstpat' || slots[0].k === 'restart') ? 0 : 1;
    let sdaPrev = 1;
    const sclPts = [`M${left},${Y(yScl, sclPrev)}`];
    const sclTo = (x, v) => {
      const xR = Math.round(x * 10) / 10;
      if (v !== sclPrev) {
        sclPts.push(`L${xR},${Y(yScl, sclPrev)}`, `L${xR},${Y(yScl, v)}`);
        sclPrev = v;
      } else {
        sclPts.push(`L${xR},${Y(yScl, v)}`);
      }
    };

    const bindHit = (a, w, info) => {
      const hit = el('rect', { x: a, y: 4, width: w, height: ySda + 42, class: 'w-hit' });
      hit.appendChild(el('title', {}, info.replace(/ · /g, '\n')));
      hit.addEventListener('mouseenter', () => { probe.textContent = info; });
      hit.addEventListener('click', () => {
        svg.querySelectorAll('.w-hit.active').forEach((h) => h.classList.remove('active'));
        hit.classList.add('active');
        probe.textContent = info;
      });
      svg.appendChild(hit);
    };

    slots.forEach((s, i) => {
      const { a, b, w } = xPos[i];
      if (s.k === 'S') {
        // START: SCL high -> SDA falls at 0.42w while SCL is high -> SCL falls at 0.82w (t_HD_STA)
        const xSdaFall = a + w * 0.42;
        const xSclFall = a + w * 0.82;
        sclTo(a, 1);
        sclTo(xSclFall, 0);
        sclTo(b, 0);
        const cls = s.by === 'T' ? 'w-tgt' : 'w-ctl';
        svg.appendChild(el('path', {
          d: `M${a},${Y(ySda, sdaPrev)} L${a},${Y(ySda, 1)} L${xSdaFall},${Y(ySda, 1)} L${xSdaFall},${Y(ySda, 0)} L${b},${Y(ySda, 0)}`,
          class: cls,
        }));
        svg.appendChild(el('text', { x: a + w / 2, y: ySda + 44, class: 'w-cond' }, 'S'));
        bindHit(a, w, `[Slot ${i}] START (S) · SDA falls while SCL is high, then SCL falls after tHD_STA · Initiated by ${s.by === 'T' ? 'Target (IBI / HJ / CRR)' : 'Active Controller'}`);
        sdaPrev = 0;
      } else if (s.k === 'Sr') {
        // Repeated START: SCL low -> SDA rises to 1 at 0.14w -> SCL rises at 0.34w -> SDA falls at 0.62w -> SCL falls at 0.86w
        const m1 = a + w * 0.14, m2 = a + w * 0.34, m3 = a + w * 0.62, m4 = a + w * 0.86;
        sclTo(a, 0);
        sclTo(m2, 1);
        sclTo(m4, 0);
        sclTo(b, 0);
        svg.appendChild(el('path', {
          d: `M${a},${Y(ySda, sdaPrev)} L${m1},${Y(ySda, sdaPrev)} L${m1},${Y(ySda, 1)} L${m3},${Y(ySda, 1)} L${m3},${Y(ySda, 0)} L${b},${Y(ySda, 0)}`,
          class: 'w-ctl',
        }));
        svg.appendChild(el('text', { x: a + w / 2, y: ySda + 44, class: 'w-cond' }, 'Sr'));
        bindHit(a, w, `[Slot ${i}] Repeated START (Sr) · SDA pre-rises while SCL is low, SCL rises, SDA falls while SCL is high, then SCL falls · Driven by Controller`);
        sdaPrev = 0;
      } else if (s.k === 'P') {
        // STOP: SCL low -> SDA pre-low at 0.14w -> SCL rises at 0.38w -> SDA rises at 0.68w while SCL stays high
        const m1 = a + w * 0.14, m2 = a + w * 0.38, m3 = a + w * 0.68;
        sclTo(a, 0);
        sclTo(m2, 1);
        sclTo(b, 1);
        svg.appendChild(el('path', {
          d: `M${a},${Y(ySda, sdaPrev)} L${m1},${Y(ySda, sdaPrev)} L${m1},${Y(ySda, 0)} L${m3},${Y(ySda, 0)} L${m3},${Y(ySda, 1)} L${b},${Y(ySda, 1)}`,
          class: 'w-ctl',
        }));
        svg.appendChild(el('text', { x: a + w / 2, y: ySda + 44, class: 'w-cond' }, 'P'));
        bindHit(a, w, `[Slot ${i}] STOP (P) · SCL rises first, then SDA rises while SCL is high (Bus Free begins) · Driven by Controller only`);
        sdaPrev = 1;
      } else if (s.k === 'exit') {
        // HDR Exit Pattern: SCL held low while SDA makes 4 falling edges (starts high, ends low)
        sclTo(a, 0);
        sclTo(b, 0);
        const seg = w / 8;
        let d = `M${a},${Y(ySda, sdaPrev)} L${a + seg * 0.5},${Y(ySda, 1)} `;
        for (let e = 0; e < 4; e++) {
          const xf = a + seg * (1 + e * 1.8);
          const xr = xf + seg * 0.9;
          d += `L${xf},${Y(ySda, 1)} L${xf},${Y(ySda, 0)} `;
          if (e < 3) d += `L${xr},${Y(ySda, 0)} L${xr},${Y(ySda, 1)} `;
        }
        d += `L${b},${Y(ySda, 0)}`;
        svg.appendChild(el('path', { d, class: 'w-ctl' }));
        svg.appendChild(el('rect', { x: a + 1, y: ySda + 32, width: w - 2, height: 5, class: 'w-ph-pp' }));
        svg.appendChild(el('text', { x: a + w / 2, y: ySda + 45, class: 'w-cond' }, 'EXIT (4↓)'));
        bindHit(a, w, `[Slot ${i}] HDR Exit Pattern (Basic v1.2 §4.3.10.2) · 4 SDA falling edges while SCL held low, followed by STOP · Mandatory on ALL I3C targets`);
        sdaPrev = 0;
      } else if (s.k === 'restart') {
        // HDR Restart Pattern: SCL held low while SDA makes 2 falls + 2 rises (ends high), then SCL validating pulse
        const xRise = b - w * 0.22, xFall = b - w * 0.06;
        sclTo(a, 0);
        sclTo(xRise, 1);
        sclTo(xFall, 0);
        sclTo(b, 0);
        const u = (xRise - a) / 5;
        const d = `M${a},${Y(ySda, sdaPrev)} L${a + u * 0.4},${Y(ySda, 1)} L${a + u},${Y(ySda, 1)} L${a + u},${Y(ySda, 0)} L${a + 2 * u},${Y(ySda, 0)} L${a + 2 * u},${Y(ySda, 1)} L${a + 3 * u},${Y(ySda, 1)} L${a + 3 * u},${Y(ySda, 0)} L${a + 4 * u},${Y(ySda, 0)} L${a + 4 * u},${Y(ySda, 1)} L${b},${Y(ySda, 1)}`;
        svg.appendChild(el('path', { d, class: 'w-ctl' }));
        svg.appendChild(el('rect', { x: a + 1, y: ySda + 32, width: w - 2, height: 5, class: 'w-ph-pp' }));
        svg.appendChild(el('text', { x: a + w / 2, y: ySda + 45, class: 'w-cond' }, 'HDR RST (2↓↑)'));
        bindHit(a, w, `[Slot ${i}] HDR Restart Pattern (Basic v1.2 §6.1.2) · 2 SDA falls + 2 rises (ends high) while SCL held low, then SCL pulse · Keeps bus in HDR mode`);
        sdaPrev = 1;
      } else if (s.k === 'rstpat') {
        // Target Reset Pattern: SCL held low while SDA makes 14 transitions (7 falls + 7 rises, ends high + quiet tDIG_H)
        sclTo(a, 0);
        sclTo(b, 0);
        const activeW = w * 0.86;
        const step = activeW / 15;
        let d = `M${a},${Y(ySda, sdaPrev)} L${a + step * 0.5},${Y(ySda, 1)} `;
        let lvl = 1;
        for (let t = 1; t <= 14; t++) {
          const xt = a + step * t;
          lvl = lvl ? 0 : 1;
          d += `L${xt},${Y(ySda, lvl ? 0 : 1)} L${xt},${Y(ySda, lvl)} `;
        }
        d += `L${b},${Y(ySda, 1)}`;
        svg.appendChild(el('path', { d, class: 'w-ctl' }));
        svg.appendChild(el('rect', { x: a + 1, y: ySda + 32, width: w - 2, height: 5, class: 'w-ph-pp' }));
        svg.appendChild(el('text', { x: a + w / 2, y: ySda + 45, class: 'w-cond' }, '14× SDA (7↓7↑) + quiet'));
        bindHit(a, w, `[Slot ${i}] Target Reset Pattern (Basic v1.2 §4.3.9.3) · 14 SDA transitions (7 falls, 7 rises → ends high) while SCL held low + ≥tDIG_H quiet before Sr + P`);
        sdaPrev = 1;
      } else if (s.k === 'ddr') {
        // Dual-edge HDR-DDR clock cycle:
        // b1 setup while SCL=0 -> sampled at SCL rise (0.36w); b0 setup while SCL=1 (0.56w) -> sampled at SCL fall (0.88w)
        const xChg1 = a + w * 0.08, xRise = a + w * 0.36, xChg0 = a + w * 0.54, xFall = a + w * 0.88;
        sclTo(a, 0);
        sclTo(xRise, 1);
        sclTo(xFall, 0);
        sclTo(b, 0);
        const cls1 = DRV_CLASS[s.drv1 || 'C'] + (s.od1 && s.b1 === 1 ? ' w-od' : '');
        const cls0 = DRV_CLASS[s.drv0 || s.drv1 || 'C'] + (s.od0 && s.b0 === 1 ? ' w-od' : '');
        svg.appendChild(el('path', {
          d: `M${a},${Y(ySda, sdaPrev)} L${xChg1},${Y(ySda, sdaPrev)} L${xChg1},${Y(ySda, s.b1)} L${xChg0},${Y(ySda, s.b1)}`,
          class: cls1,
        }));
        svg.appendChild(el('path', {
          d: `M${xChg0},${Y(ySda, s.b1)} L${xChg0},${Y(ySda, s.b0)} L${b},${Y(ySda, s.b0)}`,
          class: cls0,
        }));
        svg.appendChild(el('text', { x: a + w * 0.28, y: ySda + 18, class: 'w-bit' }, s.b1));
        svg.appendChild(el('text', { x: a + w * 0.74, y: ySda + 18, class: 'w-bit' }, s.b0));
        svg.appendChild(el('rect', { x: a + 1, y: ySda + 32, width: w / 2 - 2, height: 5, class: s.od1 ? 'w-ph-od' : 'w-ph-pp' }));
        svg.appendChild(el('rect', { x: a + w / 2 + 1, y: ySda + 32, width: w / 2 - 2, height: 5, class: s.od0 ? 'w-ph-od' : 'w-ph-pp' }));
        bindHit(a, w, `[DDR clk ${i}] ${TAG_NAME[s.tag] || s.tag}: ↑rise=${s.b1} (${DRV_NAME[s.drv1 || 'C']}), ↓fall=${s.b0} (${DRV_NAME[s.drv0 || s.drv1 || 'C']})${s.note ? ' · ' + s.note : ''}`);
        sdaPrev = s.b0;
      } else {
        // Standard SDR bit: SCL low -> SDA changes at 0.08w (tHD_DAT) -> SCL rises at 0.38w -> stable high sample -> SCL falls at 0.86w
        const xChg = s.v !== sdaPrev ? a + w * 0.1 : a;
        const xRise = a + w * 0.38;
        const xFall = a + w * 0.86;
        sclTo(a, 0);
        sclTo(xRise, 1);
        sclTo(xFall, 0);
        sclTo(b, 0);
        const cls = DRV_CLASS[s.drv] + (s.od && s.v === 1 ? ' w-od' : '');
        const dPath = s.v !== sdaPrev
          ? `M${a},${Y(ySda, sdaPrev)} L${xChg},${Y(ySda, sdaPrev)} L${xChg},${Y(ySda, s.v)} L${b},${Y(ySda, s.v)}`
          : `M${a},${Y(ySda, s.v)} L${b},${Y(ySda, s.v)}`;
        svg.appendChild(el('path', { d: dPath, class: cls }));
        if (w >= 13) svg.appendChild(el('text', { x: a + w * 0.56, y: ySda + 18, class: 'w-bit' }, s.v));
        svg.appendChild(el('rect', { x: a + 1, y: ySda + 32, width: Math.max(1, w - 2), height: 5, class: s.od ? 'w-ph-od' : 'w-ph-pp' }));
        bindHit(a, w, `[Slot ${i}] ${TAG_NAME[s.tag] || s.tag} = ${s.v} · Driven by: ${DRV_NAME[s.drv]} · ${s.od ? 'Open-drain (1 = released to pull-up)' : 'Push-pull (actively driven)'}`);
        sdaPrev = s.v;
      }
    });

    svg.insertBefore(el('path', { d: sclPts.join(' '), class: 'w-scl' }), svg.firstChild);

    // Group brackets
    const yG = ySda + 58;
    frame.groups.forEach((g, gi) => {
      if (!xPos[g.start] || !xPos[g.end - 1]) return;
      const a = xPos[g.start].a + 2;
      const b = xPos[g.end - 1].b - 2;
      svg.appendChild(el('path', { d: `M${a},${yG} L${a},${yG + 6} L${b},${yG + 6} L${b},${yG}`, class: `w-br g-${g.cls}` }));
      const narrow = b - a < 62;
      svg.appendChild(el('text', { x: (a + b) / 2, y: yG + 19 + (narrow && gi % 2 ? 13 : 0), class: `w-glabel g-${g.cls}` }, g.label));
    });

    if (title) svg.appendChild(el('text', { x: left, y: height - 2, class: 'w-title' }, title));
    scroller.appendChild(svg);
    host.appendChild(scroller);

    const legend = document.createElement('div');
    legend.className = 'wave-legend';
    legend.innerHTML = `<span><i class="lg w-ctl"></i>Controller drives</span>
      <span><i class="lg w-tgt"></i>Target drives</span>
      <span><i class="lg w-pull"></i>Released (pull-up)</span>
      <span><i class="lg dashed"></i>'1' in OD = released</span>
      <span><i class="lg ph-od"></i>Open-drain</span>
      <span><i class="lg ph-pp"></i>Push-pull</span>`;
    host.appendChild(legend);
  };

  paint();
}
