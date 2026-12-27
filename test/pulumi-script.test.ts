import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import pulumiPackage from '@pulumi/pulumi/package.json' with { type: 'json' };

// Runs a copy of the script with a fake CLI that prints its arguments and environment.
const root = realpathSync(mkdtempSync(join(tmpdir(), 'pulumi-script-')));
after(() => rmSync(root, { recursive: true }));
mkdirSync(join(root, '.pulumi/bin'), { recursive: true });
mkdirSync(join(root, 'scripts'));
cpSync('scripts/pulumi.sh', join(root, 'scripts/pulumi.sh'));
writeFileSync(
  join(root, '.pulumi/bin/pulumi'),
  `#!/bin/sh\nif [ "$1" = version ]; then echo v${pulumiPackage.version}; else echo "ARGS $*"; env; fi\n`,
  { mode: 0o755 },
);

// Without the environment and the settings of this machine: from a Git hook, GIT_DIR would point to the real repository.
const git = (...args: string[]) => {
  const { status, stderr } = spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  });
  assert.equal(status, 0, stderr);
};
git('init', '-q');

// A fake Docker with one Floci, started from the folder FAKE_FOLDER.
mkdirSync(join(root, 'bin'));
writeFileSync(
  join(root, 'bin/docker'),
  `#!/bin/sh
case "$*" in
  "ps -q --filter label=com.docker.compose.service=floci --filter label=com.docker.compose.project.working_dir=$FAKE_FOLDER") echo id ;;
  ps*) ;;
  "port id 4566") echo "$FAKE_ADDRESS" ;;
  *) exit 1 ;;
esac
`,
  { mode: 0o755 },
);

const approved = { AWS_DEV_ACCOUNT_ID: '111122223333', AWS_DEV_PROFILE: 'cheapest-backend' };

const run = (args: string[], env: NodeJS.ProcessEnv = {}, folder = root) =>
  spawnSync('sh', [join(folder, 'scripts/pulumi.sh'), ...args], {
    encoding: 'utf8',
    env: { PATH: `${root}/bin:${process.env.PATH}`, HOME: root, FAKE_FOLDER: root, FAKE_ADDRESS: '127.0.0.1:4567', ...env },
  });

test('local-floci hides the AWS settings of the machine', () => {
  const { status, stdout } = run(['local-floci', 'destroy'], {
    AWS_ACCESS_KEY_ID: 'real',
    AWS_PROFILE: 'real',
    AWS_ENDPOINT_URL_STS: 'https://sts.amazonaws.com',
    AWS_DEV_ACCOUNT_ID: '111122223333',
  });
  assert.equal(status, 0);
  assert.match(stdout, /^ARGS .* destroy --stack local-floci$/m);
  assert.deepEqual([...new Set(stdout.match(/^AWS_.*$/gm))].sort(), [
    'AWS_CONFIG_FILE=/dev/null',
    'AWS_EC2_METADATA_DISABLED=true',
    'AWS_ENDPOINT_URL=http://127.0.0.1:1',
    'AWS_SHARED_CREDENTIALS_FILE=/dev/null',
  ]);
});

test('local-floci uses the Floci of this worktree, also for the commands that read the state', () => {
  const { stdout } = run(['local-floci', 'destroy'], { FLOCI_ENDPOINT: 'http://localhost:9999' });
  assert.match(stdout, /^FLOCI_ENDPOINT=http:\/\/127\.0\.0\.1:4567$/m);
  assert.match(stdout, /^PULUMI_RUN_PROGRAM=true$/m);
});

test('only local-floci accepts another state folder, and each AWS account has its own', () => {
  const env = { PULUMI_LOCAL_STATE_DIR: join(root, 'other-state'), ...approved };
  const backend = (stack: string, e = {}) => run([stack, 'up'], e).stdout.match(/^PULUMI_BACKEND_URL=(.*)$/m)?.[1];
  assert.equal(backend('local-floci'), `file://${root}/.pulumi-state`);
  assert.equal(backend('local-floci', env), `file://${root}/other-state`);
  assert.equal(backend('aws-dev', env), `file://${root}/.pulumi-state-aws/111122223333`);
  // With one state for both, `up` in the second account would forget what is in the first one.
  const other = { ...approved, AWS_DEV_ACCOUNT_ID: '444455556666' };
  assert.equal(backend('aws-dev', other), `file://${root}/.pulumi-state-aws/444455556666`);
});

test('local-floci does not start Pulumi when Floci is not running', () => {
  for (const env of [{ FAKE_FOLDER: '/another/worktree' }, { FAKE_ADDRESS: '' }, { FAKE_ADDRESS: '0.0.0.0:4567' }]) {
    const { status, stdout, stderr } = run(['local-floci', 'up'], env);
    assert.notEqual(status, 0);
    assert.equal(stdout, '');
    assert.match(stderr, /docker compose up/);
  }
});

// import, refresh and destroy do not run the program, so the script must refuse them too.
for (const command of ['up', 'import', 'refresh', 'destroy']) {
  test(`aws-dev ${command} does not start Pulumi without a valid account ID and its own profile`, () => {
    for (const [name, value] of [
      ['AWS_DEV_ACCOUNT_ID', undefined],
      ['AWS_DEV_ACCOUNT_ID', ''],
      ['AWS_DEV_ACCOUNT_ID', 'yes'],
      ['AWS_DEV_ACCOUNT_ID', '1111222233334'],
      ['AWS_DEV_ACCOUNT_ID', '2'],
      ['AWS_DEV_ACCOUNT_ID', '111122223333\n444455556666'],
      ['AWS_DEV_PROFILE', undefined],
      ['AWS_DEV_PROFILE', ''],
      ['AWS_DEV_PROFILE', 'default'],
    ] as const) {
      const { status, stdout, stderr } = run(['aws-dev', command], { ...approved, AWS_PROFILE: 'other', [name]: value });
      assert.notEqual(status, 0);
      assert.equal(stdout, '');
      assert.match(stderr, new RegExp(name));
    }
  });
}

test('aws-dev uses only the approved account and profile, and no emulator', () => {
  const { status, stdout } = run(['aws-dev', 'preview'], {
    ...approved,
    AWS_PROFILE: 'other',
    AWS_ACCESS_KEY_ID: 'other',
    AWS_REGION: 'eu-west-1',
    AWS_ENDPOINT_URL: 'http://localhost:4566',
    FLOCI_ENDPOINT: 'http://localhost:4566',
    PULUMI_RUN_PROGRAM: 'true',
  });
  assert.equal(status, 0);
  assert.match(stdout, /^ARGS .* preview --stack aws-dev$/m);
  assert.deepEqual([...new Set(stdout.match(/^(AWS_|FLOCI_|PULUMI_RUN).*$/gm))].sort(), [
    'AWS_DEV_ACCOUNT_ID=111122223333',
    'AWS_EC2_METADATA_DISABLED=true',
    'AWS_IGNORE_CONFIGURED_ENDPOINT_URLS=true',
    'AWS_PROFILE=cheapest-backend',
  ]);
});

test('the aws-dev state is in the main checkout, so removing a worktree does not lose it', () => {
  const worktree = join(root, 'worktree');
  git('commit', '-q', '--allow-empty', '-m', 'x');
  git('worktree', 'add', '-q', worktree);
  cpSync(join(root, 'scripts'), join(worktree, 'scripts'), { recursive: true });
  symlinkSync(join(root, '.pulumi'), join(worktree, '.pulumi'));
  const { stdout } = run(['aws-dev', 'up'], { ...approved, GIT_DIR: '/other/.git', GIT_COMMON_DIR: '/other/.git' }, worktree);
  assert.match(stdout, new RegExp(`^PULUMI_BACKEND_URL=file://${root}/.pulumi-state-aws/111122223333$`, 'm'));
});

test('aws-dev does not put its state in another repository that contains this folder', () => {
  const copy = join(root, 'copy');
  cpSync(join(root, 'scripts'), join(copy, 'scripts'), { recursive: true });
  const { status, stdout, stderr } = run(['aws-dev', 'up'], approved, copy);
  assert.notEqual(status, 0);
  assert.equal(stdout, '');
  assert.match(stderr, /Git checkout/);
});

test('any other stack does not start Pulumi', () => {
  const { status, stdout } = run(['prod', 'up'], approved);
  assert.notEqual(status, 0);
  assert.equal(stdout, '');
});
