import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { architectures, breakEven, charge, defaults, monthly } from '../cost/model.ts';
import { report } from '../cost/report.ts';

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} is not ${expected}`);
const sum = (...values: (number | undefined)[]) => values.reduce<number>((a, b) => a + b!, 0);

// https://aws.amazon.com/lambda/pricing/, read on 2026-12-26.
test('matches the examples that AWS publishes', () => {
  // Event Functions, example 1: 3M requests, 120 ms, 1536 MB, x86, with the free tier.
  const event = architectures['Function URL + Lambda']!(
    { ...defaults, requests: 3e6, retryRate: 0, coldStartRate: 0, durationMs: 120, memoryMb: 1536, arch: 'X86' },
    true,
  );
  near(sum(event['Lambda requests'], event['Lambda compute']), 2.73);

  // Example 3: 6M requests, 280 ms, 2048 MB of ephemeral storage, x86.
  const storage = architectures['Function URL + Lambda']!(
    { ...defaults, requests: 6e6, retryRate: 0, coldStartRate: 0, durationMs: 280, ephemeralMb: 2048, arch: 'X86' },
    true,
  );
  near(storage['Ephemeral storage']!, 0.08);

  // Web Functions, example 2: 10M requests, 50 ms of CPU, 0.29 GB for 30 days.
  near(charge('webRequest', 1e7) + charge('webCpuSecond', 5e5) + charge('webGbSecond', 0.29 * 2_592_000), 19.61);
});

test('applies volume tiers and free allowances', () => {
  near(charge('httpApiRequest', 400e6), 300 + 90);
  assert.equal(charge('requestArm', 1e6, 'freeRequests'), 0);
  near(charge('requestArm', 2e6, 'freeRequests'), 0.2);
});

test('an idle month costs nothing, except for the server', () => {
  for (const name of Object.keys(architectures)) {
    assert.equal(monthly(name, { requests: 0 }) === 0, !name.startsWith('Lightsail'), name);
  }
});

test('a break-even needs the first architecture to be cheaper at first', () => {
  assert.throws(() => breakEven('Lightsail server, 0.5 GB', 'HTTP API + Lambda'), /not cheaper/);
});

test('the document has the tables of the current model and prices', () => {
  assert.ok(readFileSync('docs/cost-model.md', 'utf8').includes(report()), 'run `pnpm cost` and copy its output to docs/cost-model.md');
});

test('the text of README and the document has the current total', () => {
  const total = `$${monthly('HTTP API + Lambda', { requests: 1e6 }).toFixed(2)}`;
  assert.ok(readFileSync('README.md', 'utf8').includes(`would cost about ${total}`), `README.md must say ${total}`);
  assert.ok(readFileSync('docs/cost-model.md', 'utf8').includes(`costs ${total} a month for 1 million`), `the result in docs/cost-model.md must say ${total}`);
});
