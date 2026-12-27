// Shared UI helpers, verification badges, bit-field diagrams, steppers, and tabs.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Source & verification badges. Every technical claim carries an explicit provenance tag.
export const V = (what = 'Linux mipi-i3c-hci / i3c core') =>
  `<span class="src v" title="Verified against Linux kernel I3C sources (drivers/i3c, include/linux/i3c)">✓ ${what}</span>`;
export const B12 = (sec = '') =>
  `<span class="src b12" title="Verified against MIPI I3C Basic Specification v1.2">✓ Basic v1.2${sec ? ' ' + sec : ''}</span>`;
export const H12 = (sec = '') =>
  `<span class="src h12" title="Verified against MIPI I3C Host Controller Interface (HCI) Specification v1.2">✓ HCI v1.2${sec ? ' ' + sec : ''}</span>`;
export const RTLB = (what = 'verified RTL') =>
  `<span class="src rtlb" title="Implemented and verified in this repository's SystemVerilog RTL and cocotb testbench">⚙ ${what}</span>`;
export const S = (what = 'full I3C spec') =>
  `<span class="src s" title="Defined in full MIPI I3C v1.2 (non-Basic optional feature) or board-specific datasheet">${what ? '⚑ ' + what : '⚑ spec'}</span>`;
export const D = (what = 'design guidance') =>
  `<span class="src d" title="Engineering design guidance for RTL/driver implementers, not a normative spec mandate">✎ ${what}</span>`;

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function parseNum(str) {
  const s = String(str).trim().toLowerCase().replace(/_/g, '');
  if (!s) return NaN;
  if (s.startsWith('0x')) return parseInt(s.slice(2), 16);
  if (s.startsWith('0b')) return parseInt(s.slice(2), 2);
  if (/^[0-9a-f]+h$/.test(s)) return parseInt(s.slice(0, -1), 16);
  return /^[0-9]+$/.test(s) ? parseInt(s, 10) : parseInt(s, 16);
}

export function parseBytes(str) {
  return String(str).split(/[\s,]+/).filter(Boolean).map(parseNum).filter((n) => !Number.isNaN(n)).map((n) => n & 0xff);
}

// Interactive bit-field diagram. fields: [{name, hi, lo, desc}], total bits.
// Renders rows of 32 bits, MSB on the left, inside a horizontal scroll wrapper.
export function bitDiagram(host, fields, totalBits, value, { onPick, rowBits = 32 } = {}) {
  host.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'bitmap-scroll';
  const byBit = new Array(totalBits).fill(null);
  fields.forEach((f) => { for (let b = f.lo; b <= f.hi; b++) byBit[b] = f; });
  for (let rowHi = totalBits - 1; rowHi >= 0; rowHi -= rowBits) {
    const rowLo = Math.max(0, rowHi - rowBits + 1);
    const row = document.createElement('div');
    row.className = 'bitrow';
    let b = rowHi;
    while (b >= rowLo) {
      const f = byBit[b];
      let lo = b;
      while (lo - 1 >= rowLo && byBit[lo - 1] === f) lo--;
      const n = b - lo + 1;
      const cell = document.createElement('div');
      cell.className = 'bf' + (f ? '' : ' rsv');
      cell.style.flex = `${n} 1 0`;
      let valTxt = '';
      if (value !== undefined && value !== null) {
        const v = Number((BigInt(value) >> BigInt(lo)) & ((1n << BigInt(n)) - 1n));
        valTxt = n > 4 ? '0x' + v.toString(16).toUpperCase() : v.toString(2).padStart(n, '0');
      }
      cell.innerHTML = `<div class="bn"><span>${b}</span><span>${n > 1 ? lo : ''}</span></div>
        <div class="fn" title="${f ? esc(f.name) : 'reserved'}">${f ? esc(f.name) : 'rsvd'}</div>
        <div class="fv">${valTxt}</div>`;
      if (f && onPick) {
        cell.addEventListener('click', () => {
          wrap.querySelectorAll('.bf.sel').forEach((x) => x.classList.remove('sel'));
          cell.classList.add('sel');
          onPick(f);
        });
      }
      row.appendChild(cell);
      b = lo - 1;
    }
    wrap.appendChild(row);
  }
  host.appendChild(wrap);
}

// Step-through helper: list items + prev/next + callback.
export function stepper(host, steps, onStep) {
  host.innerHTML = `<div class="row"><button type="button" class="btn ghost" data-a="prev">◀ Prev</button>
    <button type="button" class="btn" data-a="next">Next ▶</button><button type="button" class="btn ghost" data-a="reset">Reset</button>
    <span class="muted" data-a="pos"></span></div><ol class="steps"></ol>`;
  const ol = host.querySelector('ol');
  steps.forEach((s, idx) => {
    const li = document.createElement('li');
    li.innerHTML = s.html || s;
    li.style.cursor = 'pointer';
    li.addEventListener('click', () => { i = idx; draw(); });
    ol.appendChild(li);
  });
  let i = 0;
  const draw = () => {
    [...ol.children].forEach((li, j) => { li.className = j === i ? 'on' : j < i ? 'past' : ''; });
    host.querySelector('[data-a=pos]').textContent = i < 0 ? 'Click Next or any step' : `Step ${i + 1} / ${steps.length}`;
    host.querySelector('[data-a=prev]').disabled = i <= 0;
    host.querySelector('[data-a=next]').disabled = i >= steps.length - 1;
    if (onStep) onStep(i, steps[i]);
  };
  host.addEventListener('click', (e) => {
    const a = e.target.dataset.a;
    if (a === 'next' && i < steps.length - 1) i++;
    else if (a === 'prev' && i > 0) i--;
    else if (a === 'reset') i = 0;
    else return;
    draw();
  });
  draw();
}

// Accessible tab bar helper: defs = [{id, label, render(panelEl)}]
export function tabs(host, defs, initialId) {
  let active = initialId || defs[0].id;
  host.innerHTML = `<div class="tabs-bar" role="tablist">${defs.map((d) =>
    `<button type="button" role="tab" class="tab-btn" data-tab="${esc(d.id)}">${d.label}</button>`).join('')}</div><div class="tab-panel"></div>`;
  const bar = host.querySelector('.tabs-bar');
  const panel = host.querySelector('.tab-panel');
  const show = (id) => {
    active = id;
    bar.querySelectorAll('.tab-btn').forEach((b) => {
      const on = b.dataset.tab === active;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const def = defs.find((d) => d.id === active) || defs[0];
    def.render(panel);
    enhanceContent(panel);
  };
  bar.addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-btn');
    if (btn) show(btn.dataset.tab);
  });
  show(active);
}

// Enhances rendered DOM with responsive table wrappers and code copy buttons.
export function enhanceContent(root) {
  if (!root) return;
  root.querySelectorAll('table').forEach((tbl) => {
    if (!tbl.parentElement || tbl.parentElement.classList.contains('tscroll')) return;
    const wrap = document.createElement('div');
    wrap.className = 'tscroll';
    tbl.parentNode.insertBefore(wrap, tbl);
    wrap.appendChild(tbl);
  });
  root.querySelectorAll('pre').forEach((pre) => {
    if (pre.parentElement && pre.parentElement.classList.contains('code-wrap')) return;
    const wrap = document.createElement('div');
    wrap.className = 'code-wrap';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-btn';
    btn.textContent = 'Copy';
    btn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(pre.textContent);
        btn.textContent = 'Copied ✓';
        setTimeout(() => { btn.textContent = 'Copy'; }, 1400);
      } catch {
        btn.textContent = 'Failed';
      }
    };
    pre.parentNode.insertBefore(wrap, pre);
    wrap.appendChild(pre);
    wrap.appendChild(btn);
  });
}
