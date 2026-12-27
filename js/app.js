import { FOUNDATIONS } from './pages/foundations.js';
import { PROTOCOL } from './pages/protocol.js';
import { RTL } from './pages/rtl.js';
import { HCI } from './pages/hci.js';
import { PRACTICE } from './pages/practice.js';
import { BOOK_BASIC, BOOK_HCI, getOutline, ownerOf } from './pages/book.js';
import { CCCS } from './lib/ccc.js';
import * as H from './lib/hci.js';
import { esc, enhanceContent } from './lib/ui.js';

const SECTIONS = [
  { key: 'foundations', track: 'course', title: '1 · Foundations (Basic v1.2)', list: FOUNDATIONS },
  { key: 'protocol', track: 'course', title: '2 · Protocol in Depth (v1.2)', list: PROTOCOL },
  { key: 'rtl', track: 'course', title: '3 · Non-HCI RTL Design & Labs', list: RTL },
  { key: 'hci', track: 'course', title: '4 · MIPI I3C HCI v1.2 & Labs', list: HCI },
  { key: 'practice', track: 'course', title: '5 · Practice & Verification', list: PRACTICE },
  { key: 'book-basic', track: 'basic', title: 'Spec Book · I3C Basic v1.2', list: BOOK_BASIC },
  { key: 'book-hci', track: 'hci', title: 'Spec Book · I3C HCI v1.2', list: BOOK_HCI },
];

const PAGES = SECTIONS.flatMap((s) => s.list.map((p) => ({ ...p, sec: s.title, secKey: s.key, track: s.track })));

const DONE_KEY = 'i3c-deep-dive-done';
const TRACK_KEY = 'i3c-nav-track';
const OPEN_KEY = 'i3c-nav-open';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* unavailable */ } },
};

let savedDone = [];
try { savedDone = JSON.parse(store.get(DONE_KEY) || '[]'); } catch { savedDone = []; }
const done = new Set(savedDone.filter((id) => PAGES.some((p) => p.id === id)));
const saveDone = () => store.set(DONE_KEY, JSON.stringify([...done]));

let navTrack = store.get(TRACK_KEY) || 'course';
let navQuery = '';
let openSecs = {};
try { openSecs = JSON.parse(store.get(OPEN_KEY) || '{}'); } catch { openSecs = {}; }

const layout = document.getElementById('appLayout');
const nav = document.getElementById('nav');
const navBackdrop = document.getElementById('navBackdrop');
const main = document.getElementById('main');
const tocRail = document.getElementById('tocRail');

let tocObserver = null;

function updateProgressUI() {
  const pct = PAGES.length ? Math.round((100 * done.size) / PAGES.length) : 0;
  document.getElementById('progressText').textContent = `${done.size}/${PAGES.length}`;
  const fill = document.getElementById('progressFill');
  if (fill) fill.style.width = `${pct}%`;
}

function syncTopTracks(activePage) {
  document.querySelectorAll('.top-track-btn').forEach((b) => {
    b.classList.toggle('active', activePage.id !== 'coverage' && b.dataset.track === activePage.track);
  });
  const cov = document.getElementById('topCoverageLink');
  if (cov) cov.classList.toggle('active', activePage.id === 'coverage');
}

function drawNav(activeId) {
  const activePage = PAGES.find((p) => p.id === activeId) || PAGES[0];
  if (navTrack !== 'all' && navTrack !== activePage.track) {
    navTrack = activePage.track;
    store.set(TRACK_KEY, navTrack);
  }
  syncTopTracks(activePage);
  updateProgressUI();

  nav.innerHTML = `
    <div class="nav-top">
      <div class="nav-mode-tabs" role="tablist" aria-label="Filter navigation track">
        <button type="button" data-nt="course" class="${navTrack === 'course' ? 'active' : ''}">Course</button>
        <button type="button" data-nt="basic" class="${navTrack === 'basic' ? 'active' : ''}">Basic 1.2</button>
        <button type="button" data-nt="hci" class="${navTrack === 'hci' ? 'active' : ''}">HCI 1.2</button>
        <button type="button" data-nt="all" class="${navTrack === 'all' ? 'active' : ''}">All (${PAGES.length})</button>
      </div>
      <input id="navFilterInput" class="nav-filter" type="search" placeholder="Filter sidebar…" value="${esc(navQuery)}" aria-label="Filter sidebar items">
    </div>
    <div class="nav-scroll" id="navScroll"></div>`;

  const renderList = () => {
    const q = navQuery.trim().toLowerCase();
    const visibleSecs = SECTIONS.filter((s) => navTrack === 'all' || s.track === navTrack);
    let idxCounter = 0;
    const html = visibleSecs.map((s) => {
      const items = s.list.map((p) => {
        idxCounter++;
        return { p, n: idxCounter };
      }).filter(({ p }) => !q || (p.title + ' ' + (p.lede || '')).toLowerCase().includes(q));
      if (q && !items.length) return '';
      const doneInSec = s.list.filter((p) => done.has(p.id)).length;
      const hasActive = s.list.some((p) => p.id === activeId);
      const isOpen = q ? true : (hasActive || openSecs[s.key] !== false);
      return `<details class="nav-sec" data-sk="${s.key}" ${isOpen ? 'open' : ''}>
        <summary><span><span class="sec-caret">▸</span>${esc(s.title)}</span><span class="sec-count">${doneInSec}/${s.list.length}</span></summary>
        ${items.map(({ p, n }) => `<a href="#${p.id}" class="nav-item ${p.id === activeId ? 'active' : ''}">
          <span class="num">${n}</span>
          <span class="ntitle">${esc(p.title)}</span>
          ${done.has(p.id) ? '<span class="done" title="Completed">✓</span>' : ''}
        </a>`).join('')}
      </details>`;
    }).join('');
    const sc = document.getElementById('navScroll');
    sc.innerHTML = html || '<p class="muted" style="padding:12px 16px;font-size:13px">No matching items in this track.</p>';
    sc.querySelectorAll('details.nav-sec').forEach((d) => {
      d.addEventListener('toggle', () => {
        if (!navQuery.trim()) {
          openSecs[d.dataset.sk] = d.open;
          store.set(OPEN_KEY, JSON.stringify(openSecs));
        }
      });
    });
  };

  renderList();

  nav.querySelector('.nav-mode-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-nt]');
    if (!b) return;
    navTrack = b.dataset.nt;
    store.set(TRACK_KEY, navTrack);
    nav.querySelectorAll('.nav-mode-tabs button').forEach((x) => x.classList.toggle('active', x === b));
    renderList();
  });

  const fi = document.getElementById('navFilterInput');
  fi.addEventListener('input', () => {
    navQuery = fi.value;
    renderList();
  });
}

function buildPageToc(page) {
  if (tocObserver) { tocObserver.disconnect(); tocObserver = null; }
  const headings = [...main.querySelectorAll('#pg h2, #pg h3')].filter((h) => h.textContent.trim());
  if (headings.length < 2) {
    tocRail.className = 'toc-rail';
    tocRail.innerHTML = '';
    return;
  }
  headings.forEach((h, i) => {
    if (!h.id) {
      h.id = 'sec-' + i + '-' + h.textContent.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    }
  });
  tocRail.className = 'toc-rail has-items';
  tocRail.innerHTML = `
    <div class="toc-title">On this page</div>
    <ul class="toc-list">
      ${headings.slice(0, 36).map((h) => `<li class="toc-${h.tagName.toLowerCase()}"><a href="#${page.id}" data-target="${esc(h.id)}">${esc(h.textContent.replace(/[✓⚑✎⚙].*$/, '').trim())}</a></li>`).join('')}
    </ul>
    <div class="toc-actions">
      <button type="button" class="btn sm ${done.has(page.id) ? 'ghost' : ''}" id="railMarkBtn">${done.has(page.id) ? '✓ Completed' : 'Mark lesson done'}</button>
      <button type="button" class="btn sm ghost" id="railTopBtn">↑ Back to top</button>
    </div>`;

  tocRail.querySelectorAll('.toc-list a').forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      document.getElementById(a.dataset.target)?.scrollIntoView({ behavior: 'smooth' });
    };
  });
  document.getElementById('railTopBtn').onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  document.getElementById('railMarkBtn').onclick = () => toggleDone(page.id);

  const linksById = new Map([...tocRail.querySelectorAll('.toc-list a')].map((a) => [a.dataset.target, a]));
  tocObserver = new IntersectionObserver((entries) => {
    const vis = entries.filter((e) => e.isIntersecting);
    if (!vis.length) return;
    const topId = vis[0].target.id;
    linksById.forEach((a, id) => a.classList.toggle('active', id === topId));
  }, { rootMargin: '-72px 0px -70% 0px', threshold: 0 });
  headings.slice(0, 36).forEach((h) => tocObserver.observe(h));
}

function toggleDone(pageId) {
  done.has(pageId) ? done.delete(pageId) : done.add(pageId);
  saveDone();
  route({ preserveScroll: true });
}

function scrollToTargetSection(secParam) {
  if (!secParam) return false;
  const decoded = decodeURIComponent(secParam);
  const byData = main.querySelector(`[data-sec="${CSS.escape(decoded)}"]`);
  if (byData) { byData.scrollIntoView({ behavior: 'smooth' }); return true; }
  const byId = document.getElementById(decoded);
  if (byId) { byId.scrollIntoView({ behavior: 'smooth' }); return true; }
  const needle = decoded.toLowerCase();
  const match = [...main.querySelectorAll('#pg h2, #pg h3, #pg h4, #pg h5')].find((h) =>
    h.textContent.toLowerCase().includes(needle));
  if (match) { match.scrollIntoView({ behavior: 'smooth' }); return true; }
  return false;
}

let routeToken = 0;
let activeHash = '';
try { activeHash = location.hash.replace(/^#\/?/, ''); } catch { activeHash = ''; }
if (!activeHash) activeHash = 'intro';

function navigateHash(href) {
  const clean = String(href || '').replace(/^#\/?/, '') || 'intro';
  activeHash = clean;
  try {
    history.replaceState(null, '', '#' + clean);
  } catch { /* sandboxed preview iframe */ }
  route();
}

async function route({ preserveScroll = false } = {}) {
  const token = ++routeToken;
  const rawHash = activeHash || 'intro';
  const [idPart, queryPart] = rawHash.split('?');
  const params = new URLSearchParams(queryPart || '');
  const secParam = params.get('sec');

  const idx = Math.max(0, PAGES.findIndex((p) => p.id === idPart));
  const page = PAGES[idx];
  const savedY = window.scrollY;

  document.title = `${page.title} — I3C Deep Dive v1.2`;
  drawNav(page.id);

  const xrefsHtml = page.xrefs && page.xrefs.length
    ? `<div class="xref-bar"><span class="xref-label">Related:</span>${page.xrefs.map((x) =>
        x.href
          ? `<a href="${esc(x.href)}" class="xref-chip ${esc(x.kind || 'spec')}">${esc(x.label)}</a>`
          : `<span class="xref-chip ${esc(x.kind || 'rtl')}">${esc(x.label)}</span>`
      ).join('')}</div>`
    : '';

  const secItems = SECTIONS.find((s) => s.key === page.secKey)?.list || [];
  const posInSec = secItems.findIndex((p) => p.id === page.id) + 1;

  main.innerHTML = `
    <div class="page-head">
      <div class="crumbs-row">
        <span class="crumbs">${esc(page.sec)}</span>
        <span class="page-pos">${posInSec} / ${secItems.length}</span>
      </div>
      <h1>${esc(page.title)}</h1>
      ${page.lede ? `<p class="lede">${esc(page.lede)}</p>` : ''}
      ${xrefsHtml}
    </div>
    <div id="pg"></div>`;

  const pgEl = document.getElementById('pg');
  const res = page.render(pgEl);

  const prev = PAGES[idx - 1], next = PAGES[idx + 1];
  const pager = document.createElement('div');
  pager.className = 'pager';
  pager.innerHTML = `${prev ? `<a href="#${prev.id}">◀ ${esc(prev.title)}</a>` : '<span></span>'}
    <button type="button" class="btn ${done.has(page.id) ? 'ghost' : ''} mark">${done.has(page.id) ? '✓ Completed (undo)' : 'Mark lesson done'}</button>
    ${next ? `<a href="#${next.id}">${esc(next.title)} ▶</a>` : '<span></span>'}`;
  pager.querySelector('.mark').onclick = () => toggleDone(page.id);
  main.appendChild(pager);

  closeMobileNav();
  if (!preserveScroll) {
    main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  if (res && typeof res.then === 'function') {
    await res;
    if (token !== routeToken) return;
  }

  enhanceContent(pgEl);
  buildPageToc(page);
  if (preserveScroll) window.scrollTo(0, savedY);
  else if (secParam) setTimeout(() => scrollToTargetSection(secParam), 30);
}

function closeMobileNav() {
  nav.classList.remove('open');
  navBackdrop.classList.remove('open');
}

document.getElementById('navToggle').onclick = () => {
  if (window.innerWidth <= 900) {
    const open = nav.classList.toggle('open');
    navBackdrop.classList.toggle('open', open);
  } else {
    layout.classList.toggle('nav-collapsed');
  }
};
navBackdrop.onclick = closeMobileNav;

document.getElementById('topTracks').addEventListener('click', (e) => {
  const b = e.target.closest('.top-track-btn');
  if (!b) return;
  const tr = b.dataset.track;
  navTrack = tr;
  store.set(TRACK_KEY, tr);
  const first = SECTIONS.find((s) => s.track === tr)?.list[0];
  if (first) navigateHash(first.id);
});

document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  const href = a.getAttribute('href');
  if (!href || href === '#') return;
  e.preventDefault();
  if (!document.getElementById('searchModal').hidden) document.getElementById('searchModal').hidden = true;
  navigateHash(href);
});

// Theme handling
const root = document.documentElement;
const hostTheme = root.dataset.theme;
if (hostTheme ? hostTheme === 'dark' : (store.get('i3c-theme') === 'dark' || (!store.get('i3c-theme') && matchMedia('(prefers-color-scheme: dark)').matches))) {
  root.classList.add('dark');
}
document.getElementById('themeBtn').onclick = () => {
  root.classList.toggle('dark');
  store.set('i3c-theme', root.classList.contains('dark') ? 'dark' : 'light');
};

// ---------- Global Instant Search (Lessons + 635 Spec Sections + CCCs + HCI Regs) ----------
const searchModal = document.getElementById('searchModal');
const searchInput = document.getElementById('searchInput');
const searchResults = document.getElementById('searchResults');
let searchFilter = 'all';
let searchIndex = null;
let selIdx = 0;
let curMatches = [];

async function ensureSearchIndex() {
  if (searchIndex) return searchIndex;
  const items = [];
  PAGES.forEach((p) => {
    items.push({
      cat: p.track === 'course' ? 'lesson' : p.track,
      badge: p.track === 'course' ? 'Lesson' : p.track === 'basic' ? 'Basic Ch' : 'HCI Ch',
      title: p.title,
      sub: `${p.sec}${p.lede ? ' — ' + p.lede : ''}`,
      href: `#${p.id}`,
      kw: `${p.title} ${p.lede || ''} ${p.sec}`.toLowerCase(),
    });
  });
  CCCS.forEach((c) => {
    const codes = [c.b !== undefined ? '0x' + c.b.toString(16).padStart(2, '0') : '', c.d !== undefined ? '0x' + c.d.toString(16).padStart(2, '0') : ''].filter(Boolean).join(' / ');
    items.push({
      cat: 'ref',
      badge: 'CCC',
      title: `${c.name} (${codes})`,
      sub: `${c.pay} — ${c.what}`,
      href: '#ccc',
      kw: `ccc ${c.name} ${codes} ${c.pay} ${c.what}`.toLowerCase(),
    });
  });
  const addRegs = (list, group, href) => (list || []).forEach((r) => {
    const fnames = (r.fields || []).map((f) => f[1]).join(' ');
    const off = r.off !== undefined ? '+0x' + r.off.toString(16).toUpperCase().padStart(2, '0') : `CAP 0x${(r.capId || 0).toString(16).toUpperCase().padStart(2, '0')}`;
    items.push({
      cat: 'ref',
      badge: group,
      title: `${r.name} (${off})`,
      sub: `${r.desc}${fnames ? ' · Fields: ' + fnames : ''}`,
      href,
      kw: `register ${group} ${r.name} ${off} ${r.desc} ${fnames}`.toLowerCase(),
    });
  });
  addRegs(H.REGS, 'HCI Base', '#hci-regs');
  addRegs(H.PIO_REGS, 'HCI PIO', '#hci-regs');
  addRegs(H.RING_REGS, 'HCI Ring', '#hci-regs');
  addRegs(H.EXT_CAPS, 'HCI ExtCap', '#hci-regs');

  try {
    const ol = await getOutline();
    ol.forEach((o) => {
      const ch = ownerOf(o.spec, o.num);
      if (!ch) return;
      items.push({
        cat: o.spec,
        badge: o.spec === 'basic' ? `Basic §${o.num}` : `HCI §${o.num}`,
        title: `§${o.num} ${o.title}`,
        sub: ch.title,
        href: `#${ch.id}?sec=${encodeURIComponent(o.num)}`,
        kw: `${o.num} ${o.title} ${ch.title}`.toLowerCase(),
      });
    });
  } catch { /* outline optional offline */ }

  searchIndex = items;
  return items;
}

function renderSearchResults() {
  if (!searchIndex) {
    searchResults.innerHTML = '<p class="muted" style="padding:14px">Indexing lessons and 635 v1.2 spec sections…</p>';
    return;
  }
  const q = searchInput.value.trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  let pool = searchIndex.filter((it) => searchFilter === 'all' || it.cat === searchFilter);
  if (terms.length) {
    pool = pool
      .filter((it) => terms.every((t) => it.kw.includes(t)))
      .sort((a, b) => {
        const aTop = a.title.toLowerCase().includes(terms[0]) ? 0 : 1;
        const bTop = b.title.toLowerCase().includes(terms[0]) ? 0 : 1;
        return aTop - bTop;
      });
  }
  curMatches = pool.slice(0, 45);
  selIdx = Math.min(selIdx, Math.max(0, curMatches.length - 1));
  if (!curMatches.length) {
    searchResults.innerHTML = '<p class="muted" style="padding:16px">No matches found. Try a CCC name (e.g. RSTACT, GETCAPS), register (e.g. CHUNK_CONTROL), or spec section (e.g. 4.3.8, 6.9.5).</p>';
    return;
  }
  searchResults.innerHTML = curMatches.map((m, i) => `
    <a href="${esc(m.href)}" class="sr-item ${i === selIdx ? 'sel' : ''}" data-sri="${i}">
      <span class="sr-cat">${esc(m.badge)}</span>
      <div class="sr-body">
        <div class="sr-title">${esc(m.title)}</div>
        <div class="sr-sub">${esc(m.sub)}</div>
      </div>
    </a>`).join('');
  searchResults.querySelectorAll('.sr-item').forEach((a) => {
    a.onclick = () => closeSearch();
  });
}

async function openSearch() {
  searchModal.hidden = false;
  searchInput.focus();
  searchInput.select();
  renderSearchResults();
  await ensureSearchIndex();
  renderSearchResults();
}

function closeSearch() {
  searchModal.hidden = true;
}

document.getElementById('searchBtn').onclick = openSearch;
document.getElementById('searchClose').onclick = closeSearch;
searchModal.addEventListener('click', (e) => { if (e.target === searchModal) closeSearch(); });
searchInput.addEventListener('input', () => { selIdx = 0; renderSearchResults(); });
document.getElementById('searchFilters').addEventListener('click', (e) => {
  const b = e.target.closest('.sf-btn');
  if (!b) return;
  searchFilter = b.dataset.sf;
  document.querySelectorAll('.sf-btn').forEach((x) => x.classList.toggle('active', x === b));
  selIdx = 0;
  renderSearchResults();
});

window.addEventListener('keydown', (e) => {
  const tag = (e.target && e.target.tagName) || '';
  const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    searchModal.hidden ? openSearch() : closeSearch();
    return;
  }
  if (!searchModal.hidden) {
    if (e.key === 'Escape') { e.preventDefault(); closeSearch(); }
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      selIdx = Math.min(curMatches.length - 1, selIdx + 1);
      renderSearchResults();
      searchResults.querySelector('.sr-item.sel')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selIdx = Math.max(0, selIdx - 1);
      renderSearchResults();
      searchResults.querySelector('.sr-item.sel')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && curMatches[selIdx]) {
      e.preventDefault();
      const targetHref = curMatches[selIdx].href;
      closeSearch();
      navigateHash(targetHref);
    }
    return;
  }
  if (!inInput && e.key === '/') {
    e.preventDefault();
    openSearch();
  } else if (!inInput && e.key === '[') {
    e.preventDefault();
    document.getElementById('navToggle').click();
  }
});

window.addEventListener('hashchange', () => {
  try { activeHash = location.hash.replace(/^#\/?/, '') || 'intro'; } catch { /* ignore */ }
  route();
});
route();
