// Minimal Markdown renderer for the textbook chapters (no dependencies).
// Supports: # headings (with ids), paragraphs, **bold**, *italic*, `code`,
// [links](url), fenced code, > callouts (> **Note** ...), nested - / 1. lists,
// | tables |, --- rules, and {{V}} {{B12}} {{H12}} {{RTL}} {{S}} {{D}} badges.
import { V, B12, H12, RTLB, S, D } from './ui.js';

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function inline(t) {
  const codes = [];
  t = t.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  t = esc(t)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\{\{B12(?::([^}]*))?\}\}/g, (_, x) => B12(x || ''))
    .replace(/\{\{H12(?::([^}]*))?\}\}/g, (_, x) => H12(x || ''))
    .replace(/\{\{RTL(?::([^}]*))?\}\}/g, (_, x) => RTLB(x || 'verified RTL'))
    .replace(/\{\{V(?::([^}]*))?\}\}/g, (_, x) => V(x || 'verified'))
    .replace(/\{\{S(?::([^}]*))?\}\}/g, (_, x) => S(x || 'spec'))
    .replace(/\{\{D(?::([^}]*))?\}\}/g, (_, x) => D(x || 'design guidance'));
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
}

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '');

export function renderMarkdown(src) {
  const lines = src.replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  const isList = (l) => /^(\s*)([-*]|\d+\.)\s+/.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) {
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    const m = l.match(/^(#{1,6})\s+(.*)$/);
    if (m) {
      const lvl = m[1].length, txt = m[2];
      const numMatch = txt.match(/^((?:\d+|[A-H])(?:\.\d+)*)\s/);
      const dataSec = numMatch ? ` data-sec="${esc(numMatch[1])}"` : '';
      out.push(`<h${lvl} id="${slug(txt)}"${dataSec}>${inline(txt)}</h${lvl}>`);
      i++;
      continue;
    }
    if (/^---+\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^>\s?/.test(l)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      const kind = /^\*\*(Warning|Pitfall|Trap|Errat)/i.test(buf[0]) ? 'warn' : /^\*\*(RTL|Design)/i.test(buf[0]) ? 'rtl' : '';
      out.push(`<div class="callout ${kind}">${renderMarkdown(buf.join('\n'))}</div>`);
      continue;
    }
    if (/^\|/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|\s*$/g, '').split(/(?<!\\)\|/).map((c) => inline(c.trim().replace(/\\\|/g, '|')));
      const head = cells(rows[0]);
      const body = rows.slice(/^\|[\s:|-]+\|?\s*$/.test(rows[1] || '') ? 2 : 1);
      out.push(`<div class="tscroll"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${cells(r).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (isList(l)) {
      const items = [];
      while (i < lines.length && (isList(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const lm = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
        if (lm) items.push({ ind: lm[1].length, tag: /\d/.test(lm[2]) ? 'ol' : 'ul', text: lm[3] });
        else items[items.length - 1].text += ' ' + lines[i].trim();
        i++;
      }
      const stack = [];
      let html = '';
      for (const it of items) {
        while (stack.length && it.ind < stack[stack.length - 1].ind) html += `</li></${stack.pop().tag}>`;
        if (!stack.length || it.ind > stack[stack.length - 1].ind) { html += `<${it.tag}><li>`; stack.push({ ind: it.ind, tag: it.tag }); }
        else html += '</li><li>';
        html += inline(it.text);
      }
      while (stack.length) html += `</li></${stack.pop().tag}>`;
      out.push(html);
      continue;
    }
    if (!l.trim()) { i++; continue; }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|>|\||---)/.test(lines[i]) && !isList(lines[i])) buf.push(lines[i++]);
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }
  return out.join('\n');
}
