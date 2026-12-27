// The cost of the resources that the Pulumi program declares, as Markdown for a PR comment. See docs/cost-model.md.
import { pathToFileURL, fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { declared, type Resource } from '../infra/declared.ts';
import { architectures, defaults, type Workload } from './model.ts';
import snapshot from './prices.json' with { type: 'json' };
import { table, usd } from './report.ts';

type Price = { config: string; cost: (requests: number) => number };
type Inputs = Record<string, unknown>;

// Each resource pays for its own parts of the HTTP API + Lambda model, as if it received every request.
const parts = (names: string[], workload: Partial<Workload> = {}) => (requests: number) => {
  const costs = architectures['HTTP API + Lambda']!({ ...defaults, ...workload, requests }, false);
  return names.reduce((sum, name) => sum + costs[name]!, 0);
};

// Every resource type must be here or in `free`. They return undefined for a configuration that the model cannot price.
const priced: Record<string, (inputs: Inputs) => Price | undefined> = {
  'aws:apigatewayv2/api:Api': ({ protocolType }) =>
    protocolType === 'HTTP' ? { config: 'HTTP, with transfer out', cost: parts(['HTTP API', 'Transfer out']) } : undefined,
  'aws:lambda/function:Function': (inputs) => {
    // Lambda's own defaults, when the program does not set them.
    const memoryMb = (inputs.memorySize as number | undefined) ?? 128;
    const [processor] = (inputs.architectures as string[] | undefined) ?? ['x86_64'];
    const arch = processor === 'arm64' ? 'Arm' : 'X86';
    return { config: `${processor}, ${memoryMb} MB`, cost: parts(['Lambda requests', 'Lambda compute'], { memoryMb, arch }) };
  },
  'aws:cloudwatch/logGroup:LogGroup': ({ retentionInDays }) => {
    // Logs that never expire cost more every month, so they have no monthly cost.
    if (!retentionInDays) return undefined;
    return { config: `${retentionInDays} days`, cost: parts(['Logs'], { retentionDays: retentionInDays as number }) };
  },
};

const free = new Set([
  // IAM has no charge.
  'aws:iam/role:Role',
  'aws:iam/rolePolicy:RolePolicy',
  // API Gateway charges for requests, which the API pays, and not for its configuration.
  'aws:apigatewayv2/integration:Integration',
  'aws:apigatewayv2/route:Route',
  'aws:apigatewayv2/stage:Stage',
  // A policy statement of the function.
  'aws:lambda/permission:Permission',
]);

const price = ({ type, inputs }: Resource): Price | undefined =>
  free.has(type) ? { config: '', cost: () => 0 } : priced[type]?.(inputs);

export const monthlyInfra = (resources: Resource[], requests: number) =>
  resources.reduce((sum, r) => sum + (price(r)?.cost(requests) ?? 0), 0);

const key = (r: Resource) => `${r.type} ${r.name}`;
// The Lambda package is application code: it does not change what the resource costs.
const settings = ({ inputs: { code, sourceCodeHash, ...rest } }: Resource) => rest;
// The tolerance hides rounding: the same prices in another order can add up to a slightly different number.
const difference = (n: number) => (Math.abs(n) > 1e-9 ? `${n > 0 ? '+' : '-'}${usd(Math.abs(n))}` : usd(0));
const withoutPrice = (resources: Resource[]) => resources.filter((r) => !price(r)).map((r) => `${r.name} (${r.type})`);

/** `before` are the resources of the base branch. Without them, the report has only the current cost. */
export function infraReport(now: Resource[], before?: Resource[]) {
  const unpriced = withoutPrice(now);
  const unpricedBefore = withoutPrice(before ?? []);
  const old = new Map(before?.map((r) => [key(r), r]));
  const current = new Map(now.map((r) => [key(r), r]));

  const totals = [['Idle', 0], ['1M', 1e6], ['10M', 1e7]].map(([label, volume]) => {
    const cost = monthlyInfra(now, volume as number);
    if (!before) return [label as string, usd(cost)];
    const was = monthlyInfra(before, volume as number);
    return [label as string, usd(was), usd(cost), difference(cost - was)];
  });

  let changes = 0;
  const isFree = (id: string) => Number(free.has((current.get(id) ?? old.get(id))!.type));
  const ids = [...new Map([...old, ...current]).keys()].sort((a, b) => isFree(a) - isFree(b) || a.localeCompare(b));
  const rows = ids.map((id) => {
    const [was, is] = [old.get(id), current.get(id)];
    const change = !was ? 'added' : !is ? 'removed' : isDeepStrictEqual(settings(was), settings(is)) ? 'none' : 'changed';
    if (change !== 'none') changes++;
    const config = (r?: Resource) => r && (price(r)?.config ?? 'not priced');
    const cost = (r?: Resource) => {
      if (!r) return '-';
      return free.has(r.type) ? 'free' : price(r) ? usd(price(r)!.cost(1e6)) : 'not priced';
    };
    const { name, type } = (is ?? was)!;
    const cells = [`\`${name}\``, type.replace(/^aws:(\w+)\/\w+:/, '$1.'), [...new Set([config(was), config(is)])].filter(Boolean).join(' → ')];
    return before ? [...cells, cost(was), cost(is), change === 'none' ? change : `**${change}**`] : [...cells, cost(is)];
  });

  const paid = now.filter((r) => !free.has(r.type)).length;
  const markdown = [
    '### Monthly cost of the infrastructure',
    ...(unpriced.length
      ? [`**The total is incomplete.** Not priced: ${unpriced.join(', ')}. Classify each one in \`cost/infra.ts\`.`]
      : []),
    ...(unpricedBefore.length
      ? [`**The cost before this PR is incomplete, so the difference is not exact.** Not priced: ${unpricedBefore.join(', ')}.`]
      : []),
    ...(before ? [changes ? `Resources that this PR adds, changes or removes: ${changes}.` : 'This PR does not change the infrastructure or its cost.'] : []),
    table(before ? ['Requests/month', 'Before', 'This PR', 'Difference'] : ['Requests/month', 'Cost'], totals),
    `**Resources declared: ${now.length}** (${paid} with a cost, ${now.length - paid} free). Costs at 1M requests a month:`,
    table(['Resource', 'Type', 'Configuration', ...(before ? ['Before', 'This PR', 'Change'] : ['Cost'])], rows, 3),
    `An estimate, not a bill: list price in ${snapshot.region}, no free tier, prices from ${snapshot.fetched} and an ` +
      '[assumed workload](https://github.com/je-martinez/aws-cheapest-backend-ever/blob/main/docs/cost-model.md). ' +
      'It shows what the Pulumi program declares, not what is deployed in AWS.' +
      (before ? ' Both columns use the prices and the workload of this PR.' : ''),
  ].join('\n\n');
  return { markdown, unpriced };
}

/** The resources of the program in `folder`, for the stack that AWS would bill. */
export async function billed(folder: string): Promise<Resource[]> {
  delete process.env.FLOCI_ENDPOINT;
  process.env.AWS_DEV_ACCOUNT_ID = '111122223333'; // The program requires one; the mocks never use it.
  return (await declared(pathToFileURL(`${folder}/infra/index.ts`).href, 'aws-dev', snapshot.region)).resources;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder, baseFolder] = process.argv.slice(2);
  const now = await billed(folder!);
  let before: Resource[] | undefined;
  let failed = false;
  try {
    before = baseFolder ? await billed(baseFolder) : undefined;
  } catch (error) {
    // The base runs with the packages of this PR, which can lack one that it needs.
    console.error(error);
    failed = true;
  }
  const { markdown, unpriced } = infraReport(now, before);
  console.log(markdown + (failed ? '\n\n**The base branch could not be read, so there is no comparison.**' : ''));
  if (unpriced.length) {
    console.error(`Not priced: ${unpriced.join(', ')}. Classify each one in cost/infra.ts`);
    process.exitCode = 1;
  }
}
