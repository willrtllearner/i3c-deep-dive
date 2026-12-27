#!/usr/bin/env python3
"""Bundles app/ into a zero-external-request self-contained single-file app/index.html.

Preserves modular source files (app/index.modular.html, app/css/style.css, app/js/**, app/book/**)
while compiling inline <style>, embedded textbook Markdown chapters, and an IIFE classic <script>
so the entire 64-page platform loads in a single HTTP GET (and works in sandboxed preview iframes,
file://, and GitHub Pages without ES-module CORS or external CDN dependencies).
"""
import glob
import json
import os
import posixpath
import re
import shutil
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = ROOT

MODULES = [
    'js/lib/ui.js',
    'js/lib/outline.js',
    'js/lib/i3c.js',
    'js/lib/ccc.js',
    'js/lib/hci.js',
    'js/lib/wave.js',
    'js/lib/md.js',
    'js/pages/book.js',
    'js/pages/foundations.js',
    'js/pages/protocol.js',
    'js/pages/rtl.js',
    'js/pages/hci.js',
    'js/pages/practice.js',
    'js/app.js',
]


def mod_var(rel_path: str) -> str:
    return '__m_' + re.sub(r'[^a-zA-Z0-9]+', '_', rel_path)


def transform_module(rel_path: str) -> str:
    full = os.path.join(APP, rel_path)
    src = open(full, encoding='utf-8').read()
    cur_dir = posixpath.dirname(rel_path)
    exports = []
    out_lines = []

    for line in src.splitlines():
        m_named = re.match(r'^\s*import\s+\{([^}]+)\}\s+from\s+[\'"]([^\'"]+)[\'"];?\s*$', line)
        if m_named:
            names = m_named.group(1).strip()
            target = posixpath.normpath(posixpath.join(cur_dir, m_named.group(2)))
            out_lines.append(f'const {{ {names} }} = {mod_var(target)};')
            continue

        m_ns = re.match(r'^\s*import\s+\*\s+as\s+([A-Za-z0-9_$]+)\s+from\s+[\'"]([^\'"]+)[\'"];?\s*$', line)
        if m_ns:
            alias = m_ns.group(1)
            target = posixpath.normpath(posixpath.join(cur_dir, m_ns.group(2)))
            out_lines.append(f'const {alias} = {mod_var(target)};')
            continue

        m_exp = re.match(r'^(\s*)export\s+(const|let|var|async\s+function|function|class)\s+([A-Za-z0-9_$]+)(.*)$', line)
        if m_exp:
            indent, kw, name, rest = m_exp.groups()
            exports.append(name)
            out_lines.append(f'{indent}{kw} {name}{rest}')
            continue

        if re.match(r'^\s*(import|export)\b', line):
            raise RuntimeError(f'Unhandled import/export in {rel_path}: {line}')

        out_lines.append(line)

    body = '\n'.join(out_lines)
    if rel_path == 'js/app.js':
        return f'(function() {{\n{body}\n}})();'
    exp_obj = ', '.join(exports)
    return f'const {mod_var(rel_path)} = (function() {{\n{body}\n  return {{ {exp_obj} }};\n}})();'


def safe_inline_js(js_text: str) -> str:
    # Prevent HTML parser from prematurely closing <script> on literal </script substrings
    return re.sub(r'</(script)', r'<\/\1', js_text, flags=re.IGNORECASE)


def main() -> None:
    mod_html_path = os.path.join(APP, 'index.modular.html')
    idx_html_path = os.path.join(APP, 'index.html')
    if not os.path.exists(mod_html_path):
        shutil.copyfile(idx_html_path, mod_html_path)

    tpl = open(mod_html_path, encoding='utf-8').read()
    css = open(os.path.join(APP, 'css/style.css'), encoding='utf-8').read()

    # Collect all 38 markdown textbook chapters
    book_md = {}
    for spec in ('basic', 'hci'):
        for p in sorted(glob.glob(os.path.join(APP, 'book', spec, '*.md'))):
            key = f'{spec}/{os.path.basename(p)}'
            book_md[key] = open(p, encoding='utf-8').read()

    book_json = json.dumps(book_md, ensure_ascii=False).replace('</', r'<\/')
    chunks = [
        '(function() {',
        '"use strict";',
        f'window.__I3C_BOOK_MD = {book_json};',
    ]
    for m in MODULES:
        chunks.append(f'// --- {m} ---')
        chunks.append(transform_module(m))
    chunks.append('})();')
    bundle_js = safe_inline_js('\n'.join(chunks))

    # Validate bundled JS syntax with Node
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as tf:
        tf.write(bundle_js)
        tmp_js = tf.name
    try:
        subprocess.run(['node', '--check', tmp_js], check=True)
    finally:
        os.unlink(tmp_js)

    # Keep Google Fonts links for the live website while inlining CSS and the JS bundle
    html = re.sub(
        r'<link\s+rel="stylesheet"\s+href="css/style\.css"\s*>',
        lambda _: f'<style>\n{css}\n</style>',
        tpl,
    )
    html = re.sub(
        r'<script\s+type="module"\s+src="js/app\.js"\s*></script>',
        lambda _: f'<script>\n{bundle_js}\n</script>',
        html,
    )

    with open(idx_html_path, 'w', encoding='utf-8') as f:
        f.write(html)

    print(f'Built self-contained {idx_html_path} ({len(html):,} bytes, {len(book_md)} embedded chapters)')


if __name__ == '__main__':
    main()
