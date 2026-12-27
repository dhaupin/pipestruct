#!/usr/bin/env node
/**
 * Refusal vocabulary gate.
 *
 * Why: spec/SPEC.md section 5 says spec/refusals.json is the one address for the
 * refusal vocabulary and a port must not paraphrase a code. Docs that write
 * `pipestruct_tier_widened` for a code that ships as `tier_widened` are that
 * paraphrase, and they teach a reader a name the engine will never throw.
 *
 * Contract:
 * 1. Scan committed prose (docs/ and root markdown) for backticked
 *    snake_case identifiers.
 * 2. An identifier that looks like a refusal code (snake_case, 2+ parts) must
 *    be registered in spec/refusals.json, either as the key or as the wire code
 *    (the file's prefix and the key). Docs quote the wire code, which is what a
 *    caller sees; the key is what the engine throws.
 * 3. Identifiers that are clearly not codes are skipped by construction: keys
 *    the spec owns (`trace`, `schema`, `consumer`, ...), pack ids (`pipe_...`),
 *    and anything in the ALLOW set below. The allow set is DATA so a false
 *    positive is a one-line fix, not a regex rewrite.
 * Exit 1 on any unregistered code.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

const ALLOW = new Set([
  // structural names a reader sees, not refusals
  'schema_version', 'max_age_ms', 'armed_by_key', 'isolation', 'pack_json',
  'after_decide', 'before_decide', 'after_forward', 'on_refusal',
  // GitHub API and Actions names, not refusals (named in release-lanes.md)
  'workflow_dispatch', 'workflow_run',
  // the directory an installed package lives in, named in shell-cli.md
  'node_modules',
  // WordPress hooks and a WooCommerce AJAX action, named in the WordPress
  // guide. They are hook names, not codes the engine can throw.
  'muplugins_loaded', 'plugins_loaded', 'template_redirect', 'rest_pre_dispatch',
  'parse_request', 'get_refreshed_fragments',
  // the WordPress function a reader greps for, not a code
  'add_action',
  // the Jekyll filter the docs layout resolves the font URL through, named in
  // theme.md. It is a template filter, not a code the engine can throw.
  'relative_url',
  // the agent schema's own field and permission values (schemas/agent.json),
  // named in docs/reference/agents.md. They are data a definition carries, not
  // codes the engine throws.
  'permission_mode', 'confirm_risky', 'always_ask', 'never_ask',
]);

const walk = (dir, out = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.md')) out.push(full);
  }
  return out;
};

const files = [
  ...walk(path.join(ROOT, 'docs')),
  ...fs.readdirSync(ROOT)
    .filter((name) => name.endsWith('.md'))
    .map((name) => path.join(ROOT, name)),
];

const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'spec', 'refusals.json'), 'utf8'));
const prefix = spec.prefix ?? '';
const codes = new Set([
  ...Object.keys(spec.codes),
  ...Object.keys(spec.codes).map((code) => `${prefix}${code}`),
]);
const findings = [];

for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  text.split('\n').forEach((line, index) => {
    for (const match of line.matchAll(/`([a-z][a-z0-9]*(?:_[a-z0-9]+)+)`/g)) {
      const token = match[1];
      if (codes.has(token) || ALLOW.has(token) || token.startsWith('pipe_') || token.startsWith('worker_')) continue;
      findings.push(`${path.relative(ROOT, file)}:${index + 1} ${token}`);
    }
  });
}

if (findings.length) {
  console.error('REFUSALS: FAIL');
  for (const finding of findings) console.error(`  unregistered code: ${finding}`);
  process.exit(1);
}

console.log(`REFUSALS: PASS (${Object.keys(spec.codes).length} codes, ${files.length} files scanned)`);
