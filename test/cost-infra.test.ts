import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { billed, infraReport, monthlyInfra } from '../cost/infra.ts';
import { monthly } from '../cost/model.ts';
import { usd } from '../cost/report.ts';
import snapshot from '../cost/prices.json' with { type: 'json' };

const program = await billed(process.cwd());
const lambda = 'aws:lambda/function:Function';
const logs = 'aws:cloudwatch/logGroup:LogGroup';
/** The program with other settings in the resources of one type. */
const having = (type: string, inputs: Record<string, unknown>) =>
  program.map((r) => (r.type === type ? { ...r, inputs: { ...r.inputs, ...inputs } } : r));
const row = (markdown: string, name: string) => markdown.split('\n').find((line) => line.startsWith(`| \`${name}\``));

test('the program costs what the document says, and every resource is classified', () => {
  for (const requests of [0, 1e6, 1e7]) {
    const [actual, expected] = [monthlyInfra(program, requests), monthly('HTTP API + Lambda', { requests })];
    assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`);
  }
  assert.deepEqual(infraReport(program).unpriced, []);
  assert.match(readFileSync('infra/Pulumi.aws-dev.yaml', 'utf8'), new RegExp(`:region: ${snapshot.region}$`, 'm'));
});

test('the cost follows the settings of the resources', () => {
  const cost = (resources: typeof program) => monthlyInfra(resources, 1e6);
  assert.ok(cost(having(lambda, { memorySize: 1024 })) > cost(program));
  assert.ok(cost(having(lambda, { architectures: ['x86_64'] })) > cost(program));
  assert.ok(cost(having(logs, { retentionInDays: 30 })) > cost(program));
  assert.ok(cost(having(lambda, { ephemeralStorage: { size: 10240 } })) > cost(program));
  assert.equal(cost(having(lambda, { ephemeralStorage: { size: 512 } })), cost(program));
  assert.ok(cost(having(logs, { logGroupClass: 'INFREQUENT_ACCESS' })) < cost(program));
  // Lambda uses x86_64 and 128 MB when the program does not say.
  assert.equal(
    cost(having(lambda, { memorySize: undefined, architectures: undefined })),
    cost(having(lambda, { memorySize: 128, architectures: ['x86_64'] })),
  );
});

test('a resource without a price is named, never counted as free in silence', () => {
  const table = { type: 'aws:dynamodb/table:Table', name: 'users', inputs: {}, provider: undefined };
  const { markdown, unpriced } = infraReport([...program, table], program);
  assert.deepEqual(unpriced, ['users (aws:dynamodb/table:Table)']);
  assert.match(markdown, /total is incomplete.*users/);
  assert.match(row(markdown, 'users')!, /not priced.*added/);
  assert.equal(infraReport(having(logs, { retentionInDays: undefined })).unpriced.length, 1);
  assert.equal(infraReport(having(logs, { logGroupClass: 'DELIVERY' })).unpriced.length, 1);
  // Removing it is fine, even if its price is removed too, but the cost before is not known.
  const removed = infraReport(program, [...program, table]);
  assert.deepEqual(removed.unpriced, []);
  assert.match(removed.markdown, /cost before.*incomplete.*users/);
});

test('a setting that may have a cost is named, also in a free resource', () => {
  const stage = 'aws:apigatewayv2/stage:Stage';
  const unpriced = (type: string, inputs: Record<string, unknown>) =>
    infraReport(having(type, inputs)).unpriced.map((text) => text.split(' ')[0]);
  assert.deepEqual(unpriced(lambda, { tracingConfig: { mode: 'Active' }, layers: ['a', 'b'] }), ['tracingConfig.mode', 'layers']);
  assert.deepEqual(unpriced(stage, { routeSettings: [{ routeKey: 'x', detailedMetricsEnabled: true }] }), [
    'routeSettings.detailedMetricsEnabled',
  ]);
  const detailed = infraReport(having(stage, { defaultRouteSettings: { detailedMetricsEnabled: true } })).markdown;
  assert.match(row(detailed, 'default')!, /\| not priced \|$/);
  // Turned off, or free.
  assert.deepEqual(unpriced(lambda, { tracingConfig: { mode: 'PassThrough' }, snapStart: { applyOn: 'None' } }), []);
  assert.deepEqual(unpriced(stage, { defaultRouteSettings: { throttlingRateLimit: 10, detailedMetricsEnabled: false } }), []);
});

test('the details of each resource are in the report', () => {
  const { markdown } = infraReport(having(lambda, { ephemeralStorage: { size: 10240 } }), program);
  // GitHub only shows an alert if its marker is alone in the first line of the quote.
  assert.match(markdown, /\n\n> \[!IMPORTANT\]\n> \*\*The traffic is assumed/);
  assert.match(markdown, /\n\n> \[!NOTE\]\n> \*\*Two details/);
  for (const part of ['HTTP API', 'Transfer out', 'Lambda requests', 'Lambda compute', 'Logs']) assert.match(markdown, new RegExp(`↳ ${part}`));
  assert.match(markdown, /↳ Ephemeral storage \|  \|  \| \$0\.00 \| \$0\.0[1-9]/);
});

test('the report says when nothing changes, also when only the application code does', () => {
  const { markdown } = infraReport(program, having(lambda, { code: 'other.zip', sourceCodeHash: 'other' }));
  assert.match(markdown, /does not change the infrastructure or its cost/);
  assert.match(markdown, /^\| Difference \| \$0\.00 \| \$0\.00 \| \$0\.00 \|$/m);
  assert.equal(markdown.match(/\| none \|/g)?.length, program.length);
});

test('the report marks what is added, changed and removed', () => {
  const cheaper = infraReport(program, having(lambda, { memorySize: 1024 })).markdown;
  assert.match(row(cheaper, 'graphql')!, /arm64, 1024 MB, 512 MB of \/tmp → arm64, 256 MB, 512 MB of \/tmp .*\*\*changed\*\*/);
  assert.match(cheaper, /^\| Difference \| \$0\.00 \| -\$\d.*\| -\$\d/m);
  const without = program.filter((r) => r.type !== logs);
  assert.match(row(infraReport(program, without).markdown, 'logs')!, /\| - \| \$[\d.]+ \| \*\*added\*\*/);
  assert.match(row(infraReport(without, program).markdown, 'logs')!, /\| \$[\d.]+ \| - \| \*\*removed\*\*/);
});

test('the order of the resources does not change the cost', () => {
  const small = having(lambda, { memorySize: 128 }); // With these prices, the sum differs by 4e-15.
  const { markdown } = infraReport(small.toReversed(), small);
  assert.match(markdown, /^\| Difference \| \$0\.00 \| \$0\.00 \| \$0\.00 \|$/m);
});

test('without a readable base, the report still has the current cost', () => {
  const { status, stdout } = spawnSync(process.execPath, ['cost/infra.ts', process.cwd(), '/no-such-base'], { encoding: 'utf8' });
  assert.equal(status, 0);
  assert.match(stdout, /could not be read/);
  assert.match(stdout, /^\| \*\*Total per month \(approx\.\)\*\* \| \*\*\$0\.00\*\* \| \*\*\$[\d.]+\*\* \|/m);
  assert.doesNotMatch(stdout, /Difference/);
});

test('the summary has the monthly cost of each service and the total', () => {
  const bold = (requests: number) => `**${usd(monthly('HTTP API + Lambda', { requests }))}**`;
  const total = `| **Total per month (approx.)** | ${bold(0)} | ${bold(1e6)} | ${bold(1e7)} |`;
  const { markdown } = infraReport(program, program);
  assert.ok(markdown.includes(total), total);
  for (const service of ['API Gateway', 'CloudWatch', 'Lambda']) {
    assert.match(markdown, new RegExp(`^\\| ${service} \\| \\$0\\.00 \\| \\$[\\d.]+ \\| \\$[\\d.]+ \\|$`, 'm'));
  }
  // The details end with the same total.
  assert.ok(markdown.includes(`| **Total per month (approx.)** |  |  | ${bold(1e6)} | ${bold(1e6)} | $0.00 |`));
  // The row of the base branch has the cost before the PR.
  const bigger = having(lambda, { memorySize: 1024 });
  const before = [0, 1e6, 1e7].map((requests) => usd(monthlyInfra(bigger, requests))).join(' | ');
  assert.ok(infraReport(program, bigger).markdown.includes(`| Before this PR | ${before} |`));
  // A partial cost says so, in its service and in the total.
  const partial = infraReport(having(lambda, { tracingConfig: { mode: 'Active' } })).markdown;
  assert.match(partial, /^\| Lambda \| \$0\.00 \+ not priced \| \$[\d.]+ \+ not priced \|/m);
  assert.match(partial, /^\| \*\*Total per month \(approx\.\)\*\* \| \*\*\$0\.00 \+ not priced\*\* \|/m);
  const stage = infraReport(having('aws:apigatewayv2/stage:Stage', { accessLogSettings: { format: 'x' } })).markdown;
  assert.match(stage, /^\| API Gateway \| \$0\.00 \+ not priced \|/m);
  // A service without a price is not shown as $0.
  const table = { type: 'aws:dynamodb/table:Table', name: 'users', inputs: {}, provider: undefined };
  const added = infraReport([...program, table], program).markdown;
  assert.match(added, /^\| Difference \| \$0\.00 \+ not priced \| \$0\.00 \+ not priced \|/m);
  const removed = infraReport(program, [...program, table]).markdown;
  assert.match(removed, /^\| Before this PR \| \$0\.00 \+ not priced \|/m);
  assert.match(removed, /^\| Difference \| \$0\.00 \+ not priced \|/m);
  assert.match(removed, /^\| \*\*Total per month \(approx\.\)\*\* \|  \|  \| \*\*\$[\d.]+ \+ not priced\*\* \| \*\*\$[\d.]+\*\* \| \$0\.00 \+ not priced \|$/m);
  assert.match(infraReport([...program, table]).markdown, /^\| dynamodb \| not priced \| not priced \| not priced \|$/m);
});
