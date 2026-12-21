import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

// A load, not a resolution: `import.meta.resolve` maps a wildcard without
// checking the file exists, which is how a path to nothing looked fine.
const importSync = (specifier) => createRequire(join(root, 'package.json')).resolve(specifier);

// The package surface is what a consumer can import, and a release that
// documents an import the package does not ship is a release that lies. 0.3.0
// advertised an agent surface that `exports` did not expose and `files` did not
// include; this test is the reason that cannot happen twice.

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
};

const concrete = (pattern) => {
  if (!pattern.includes('*')) return [pattern];
  const [head, tail] = pattern.split('*');
  const base = join(root, head);
  const suffix = tail ?? '';
  return walk(base)
    .filter((path) => path.endsWith(suffix))
    .map((path) => `./${relative(root, path)}`);
};

test('every export target exists on disk', () => {
  for (const [name, target] of Object.entries(pkg.exports)) {
    if (typeof target !== 'string') continue;
    for (const path of concrete(target)) {
      assert.ok(existsSync(join(root, path)), `${name} -> ${path} does not exist`);
    }
  }
});

test('every export target is inside a shipped directory', () => {
  // package.json is always packed whatever `files` says, so it is exempt.
const ALWAYS = new Set(['package.json', 'README.md', 'LICENSE']);
const shipped = pkg.files.map((entry) => entry.replace(/\/.*$/, ''));
  for (const [name, target] of Object.entries(pkg.exports)) {
    if (typeof target !== 'string') continue;
    for (const path of concrete(target)) {
      const bare = path.replace(/^\.\//, '');
      if (ALWAYS.has(bare)) continue;
      const top = bare.split('/')[0];
      const ok = shipped.includes(top) || pkg.files.some((entry) => path.replace(/^\.\//, '').startsWith(`${entry}/`));
      assert.ok(ok, `${name} -> ${path} is outside package.json files (${pkg.files.join(', ')})`);
    }
  }
});

test('the surfaces the docs name actually load', async () => {
  const entries = ['src/index.mjs', 'src/agent.mjs', 'classifiers/openai.mjs', 'connectors/github-rest/gate.js', 'src/budget.mjs', 'src/stages.mjs'];
  for (const entry of entries) {
    const module = await import(pathToFileURL(join(root, entry)).href);
    assert.ok(Object.keys(module).length > 0, `${entry} exports nothing`);
  }
});

test('the agent surface ships: the definition, the schema and the vocabulary', () => {
  for (const entry of ['agents', 'schemas', 'classifiers', 'spec']) {
    assert.ok(pkg.files.includes(entry), `package.json files omits ${entry}`);
  }
  assert.ok(existsSync(join(root, 'agents/pipestruct-gatekeeper.md')));
  assert.ok(existsSync(join(root, 'schemas/agent.json')));
  assert.ok(existsSync(join(root, 'spec/agent-tools.json')));
});

test('the documented import paths are exported', () => {
  for (const name of ['./agent', './budget', './classify', './stages', './harness', './levers', './refusals', './contract']) {
    assert.ok(pkg.exports[name], `package.json exports has no ${name}`);
  }
  assert.ok(pkg.exports['./classifiers/*'], 'a provider must be importable by name');
  assert.ok(pkg.exports['./connectors/github-rest/gate'], 'the gate must be importable by name');
});

test('the specifiers the docs write actually resolve', () => {
  // A wildcard target may hold exactly one `*`; `./connectors/*` ->
  // `./connectors/*/*.js` resolved to `gate/github-rest/gate.js`, and
  // `pipestruct/schemas/agent.json` resolved to `agent.json.json`. Resolving the
  // documented specifiers is the only way to catch that class.
  const documented = [
    'pipestruct',
    'pipestruct/agent',
    'pipestruct/budget',
    'pipestruct/classify',
    'pipestruct/stages',
    'pipestruct/refusals',
    'pipestruct/classifiers/openai',
    'pipestruct/connectors/github-rest/gate',
    'pipestruct/schemas/agent',
    'pipestruct/schemas/record',
  ];
  for (const specifier of documented) {
    const resolved = import.meta.resolve(specifier);
    assert.ok(resolved.startsWith('file://'), `${specifier} did not resolve to a file`);
    assert.ok(existsSync(fileURLToPath(resolved)), `${specifier} resolved to a missing file`);
  }
});

test('every name the docs import from the package root is exported', async () => {
  // A documented import is a promise the package has to keep. `runtime.md`
  // imported the file ledger from the root while `src/index.mjs` never exported
  // it, so the example threw `undefined is not a function`; the specifier test
  // above resolved the package and still missed it, because resolution and a
  // named export are different promises.
  const files = [join(root, 'README.md'), ...walk(join(root, 'docs')).filter((file) => file.endsWith('.md'))];
  const names = new Set();
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'pipestruct'/g)) {
      for (const part of match[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0];
        if (name) names.add(name);
      }
    }
  }
  assert.ok(names.size > 0, 'the docs import nothing from the package root');
  const module = await import(pathToFileURL(join(root, 'src/index.mjs')).href);
  for (const name of names) {
    assert.ok(name in module, `docs import ${name} from pipestruct, but src/index.mjs does not export it`);
  }
});

// A module a consumer can import must come back. `worker-child` is a program:
// it reads stdin at import and never returns, so the `./src/*` wildcard handed
// an importer a hang instead of an error, which is worse than a refusal because
// it looks like a slow build. It is spawned by path, never by specifier, so
// blocking it costs nothing.
test('a shipped path that is a program is not importable, and everything else is', () => {
  assert.equal(pkg.exports['./src/worker-child'], null, 'worker-child must be blocked, not wildcarded');
  assert.throws(() => import.meta.resolve('pipestruct/src/worker-child'), (error) => error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED');
  // The extension form maps through the wildcard to `worker-child.mjs.mjs`,
  // so it fails to load rather than hanging. It must not reach the program.
  assert.throws(
    () => importSync('pipestruct/src/worker-child.mjs'),
    (error) => /worker-child\.mjs\.mjs/.test(error.message),
  );
});

test('every module the wildcard exposes imports without hanging', () => {
  const names = readdirSync(join(root, 'src'))
    .filter((name) => name.endsWith('.mjs') && name !== 'worker-child.mjs')
    .map((name) => name.replace(/\.mjs$/, ''));

  // One child, one import at a time, the name printed first: if it hangs, the
  // last line of output is the module that did it.
  const script = names.map((name) => `process.stdout.write(${JSON.stringify(name + '\n')}); await import('pipestruct/src/${name}');`).join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: root, encoding: 'utf8', timeout: 60_000 });

  assert.equal(result.error?.code, undefined, `a module hung on import; last one reached:\n${result.stdout}`);
  assert.equal(result.status, 0, `${result.stderr}\nlast module reached:\n${result.stdout}`);
  assert.equal(result.stdout.trim().split('\n').length, names.length, 'every module was reached');
});
