#!/usr/bin/env node
/**
 * Docs link checker (ported from dhaupin/vant scripts/check-docs-links.js).
 * Validates every markdown link in docs/:
 *   - /<baseurl>/<permalink> links must match a real frontmatter permalink
 *     (the prefix is read from docs/_config.yml; a site served under a baseurl
 *     breaks on an unprefixed link, so the unprefixed form is refused too)
 *   - other absolute links must match a permalink or resolve under docs/
 *   - relative links must resolve on disk
 * Skips code fences, inline code, external URLs, and pure anchors.
 * Exit 1 on any broken link.
 */
const fs = require('fs');
const path = require('path');
const DOCS = path.resolve(__dirname, '..', 'docs');

// The site is served under docs/_config.yml's baseurl, so a root-absolute link
// only resolves when it carries that prefix. Hardcoding a sibling's prefix here
// (the port inherited "/prestruct/") marked this site's own prefixed links
// broken while waving through the unprefixed ones that 404 in production.
const BASEURL = (() => {
    const cfg = path.join(DOCS, '_config.yml');
    if (!fs.existsSync(cfg)) return '';
    const m = fs.readFileSync(cfg, 'utf8').match(/^baseurl:\s*['"]?([^'"\s#]+)/m);
    return (m ? m[1] : '').replace(/\/+$/, '');
})();

// normalize: leading slash, no trailing slash ('' -> '/')
const norm = (s) => {
    s = '/' + String(s).replace(/^\/+|\/+$/g, '');
    return s === '/' ? '/' : s;
};

const files = [];
(function walk(d) {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const p = d + '/' + f.name;
        if (f.isDirectory() && f.name !== '_data' && f.name !== '_layouts' && f.name !== '_plugins') walk(p);
        else if (f.name.endsWith('.md')) files.push(p);
    }
})(DOCS);

const perm = new Set();
for (const f of files) {
    const t = fs.readFileSync(f, 'utf8');
    const m = t.match(/^permalink: (\S+)/m);
    if (m) perm.add(norm(m[1]));
}

let broken = 0;
for (const f of files) {
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    let inFence = false;
    for (const line of lines) {
        if (/^\s*```/.test(line)) { inFence = !inFence; continue; }
        if (inFence) continue;
        const parts = line.split('`');
        for (let s = 0; s < parts.length; s += 2) { // outside inline code only
            for (const m of parts[s].matchAll(/\]\(([^)\s]+)\)/g)) {
                let u = m[1];
                if (/^(https?:|mailto:)/.test(u)) continue;
                const anchor = u.includes('#') ? u.slice(u.indexOf('#')) : '';
                u = anchor ? u.slice(0, u.length - anchor.length) : u;
                if (!u) continue; // pure anchor
                const rel = f.replace(DOCS + '/', '');
                if (BASEURL && (u === BASEURL || u.startsWith(BASEURL + '/'))) {
                    const key = norm(u.slice(BASEURL.length));
                    if (!perm.has(key)) {
                        console.log('BROKEN (bad site permalink) in', rel, '->', m[1]);
                        broken++;
                    }
                    continue;
                }
                if (u.startsWith('/')) {
                    const key = norm(u);
                    if (perm.has(key)) {
                        console.log('BROKEN (missing site prefix - use ' + BASEURL + key + ') in', rel, '->', m[1]);
                        broken++;
                        continue;
                    }
                    if (!fs.existsSync(path.join(DOCS, u))) {
                        console.log('BROKEN (abs) in', rel, '->', m[1]);
                        broken++;
                    }
                    continue;
                }
                const p = path.resolve(path.dirname(f), u.replace(/\.md$/, ''));
                if (fs.existsSync(p + '.md') || fs.existsSync(path.join(p, 'index.md')) || fs.existsSync(p)) continue;
                console.log('BROKEN (rel) in', rel, '->', m[1]);
                broken++;
            }
        }
    }
}

console.log(broken === 0
    ? 'DOCS LINKS: PASS (' + files.length + ' files)'
    : 'DOCS LINKS: FAIL (' + broken + ' broken)');
process.exit(broken === 0 ? 0 : 1);
