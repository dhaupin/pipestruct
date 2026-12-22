import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('the Python port names a refusal detail it cannot print', () => {
  const script = `
import json
from pipestruct.refusals import Refusal

class Bad:
    def __str__(self):
        raise RuntimeError('bad str')
    def __repr__(self):
        raise RuntimeError('bad repr')

out = []
for detail in [{'a': 1}, [1, 2], Bad()]:
    try:
        raise Refusal('bad_event', detail)
    except Refusal as error:
        out.append(error.detail)
try:
    raise Refusal(['not', 'hashable'])
except Refusal as error:
    out.append(error.code)
print(json.dumps(out))
`;
  const result = spawnSync('python3', ['-c', script], { cwd: join(root, 'ports', 'python'), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const details = JSON.parse(result.stdout);
  assert.equal(details[0], '{"a": 1}');
  assert.equal(details[1], '[1, 2]');
  assert.match(details[2], /unprintable Bad/);
  assert.equal(details[3], 'unregistered_code');
});

test('the PHP port names a refusal detail it cannot stringify', () => {
  const script = `
require_once 'src/refusals.php';
$out = [];
foreach (array(array('a' => 1), array(1, 2), new class implements \\JsonSerializable {
    public function jsonSerialize(): mixed
    {
        throw new \\RuntimeException('bad json');
    }
    public function __toString(): string
    {
        throw new \\RuntimeException('bad string');
    }
}) as $detail) {
    try {
        \\Pipestruct\\Refusals::refuse('bad_event', $detail);
    } catch (\\Pipestruct\\Refusal $error) {
        $out[] = $error->detail;
    }
}
try {
    \\Pipestruct\\Refusals::refuse(array('not', 'hashable'));
} catch (\\Pipestruct\\Refusal $error) {
    $out[] = $error->refusalCode;
}
echo json_encode($out);
`;
  const result = spawnSync('php', ['-r', script], { cwd: join(root, 'ports', 'php'), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '', 'a refusal detail must not raise a PHP warning');
  assert.deepEqual(JSON.parse(result.stdout), ['{"a":1}', '[1,2]', '[unprintable object]', 'unregistered_code']);
});
