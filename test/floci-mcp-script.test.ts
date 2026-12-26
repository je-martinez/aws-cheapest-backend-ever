import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

// Runs a copy of the script with a fake npx that prints its arguments and environment, so nothing is downloaded.
const root = mkdtempSync(join(tmpdir(), 'floci-mcp-script-'));
after(() => rmSync(root, { recursive: true }));
mkdirSync(join(root, 'scripts'));
mkdirSync(join(root, 'bin'));
cpSync('scripts/floci-mcp.sh', join(root, 'scripts/floci-mcp.sh'));
writeFileSync(join(root, 'bin/npx'), '#!/bin/sh\necho "ARGS $*"; env\n', { mode: 0o755 });

// A fake Docker: Compose sets port 4567, and FAKE_OWNER is the folder of the container that uses it, if any.
writeFileSync(
  join(root, 'bin/docker'),
  `#!/bin/sh
if [ "$1" = "$FAKE_FAILURE" ]; then exit 1; fi
case "$*" in
  "compose config --format json") echo '{"services":{"floci":{"ports":[{"published":"4567"}]}}}' ;;
  "ps -q --filter publish=4567") if [ -n "$FAKE_OWNER" ]; then echo id; fi ;;
  inspect*id) echo "$FAKE_OWNER" ;;
  *) exit 1 ;;
esac
`,
  { mode: 0o755 },
);

const run = (env: NodeJS.ProcessEnv = {}) =>
  spawnSync('sh', [join(root, 'scripts/floci-mcp.sh')], {
    encoding: 'utf8',
    env: { PATH: `${root}/bin:${process.env.PATH}`, HOME: root, FAKE_OWNER: '', FAKE_FAILURE: '', ...env },
  });

test('the MCP server is read-only, uses the port of this worktree and gets no AWS settings', () => {
  // Floci stopped, and Floci running from this worktree.
  for (const FAKE_OWNER of ['', root]) {
    const { status, stdout } = run({
      FAKE_OWNER,
      AWS_ACCESS_KEY_ID: 'real',
      AWS_PROFILE: 'real',
      FLOCI_ENDPOINT: 'https://lambda.us-east-1.amazonaws.com',
      FLOCI_MCP_READ_ONLY: 'false',
    });
    assert.equal(status, 0);
    assert.match(stdout, /^ARGS -y @floci\/mcp@\d+\.\d+\.\d+$/m);
    assert.deepEqual(stdout.match(/^(AWS|FLOCI)_.*$/gm)?.sort(), [
      'AWS_CONFIG_FILE=/dev/null',
      'AWS_SHARED_CREDENTIALS_FILE=/dev/null',
      'FLOCI_CLOUD=aws',
      'FLOCI_ENDPOINT=http://127.0.0.1:4567',
      'FLOCI_MCP_READ_ONLY=true',
    ]);
  }
});

test('the MCP server does not start on the port of another worktree', () => {
  const { status, stdout, stderr } = run({ FAKE_OWNER: '/another/worktree' });
  assert.notEqual(status, 0);
  assert.equal(stdout, '');
  assert.match(stderr, /\/another\/worktree.*FLOCI_PORT/);
});

test('the MCP server does not start when it cannot check the port', () => {
  for (const FAKE_FAILURE of ['compose', 'ps', 'inspect']) {
    const { status, stdout } = run({ FAKE_FAILURE, FAKE_OWNER: root });
    assert.notEqual(status, 0, FAKE_FAILURE);
    assert.equal(stdout, '', FAKE_FAILURE);
  }
});
