// The cost of the resources that the Pulumi program declares, as Markdown for a PR comment. See docs/cost-model.md.
import { pathToFileURL, fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { declared, type Resource } from '../infra/declared.ts';
import { architectures, defaults, INCLUDED_EPHEMERAL_MB, type Workload } from './model.ts';
import snapshot from './prices.json' with { type: 'json' };
import { table, usd } from './report.ts';

type Inputs = Record<string, unknown>;
type Price = { config: string; workload?: Partial<Workload>; parts: string[] };
type Kind = {
  /** What it pays. Without this, the resource is free. Undefined for a configuration that the model cannot price. */
  price?: (inputs: Inputs) => Price | undefined;
  /** The settings that `price` reads or that cost nothing. Any other is reported. Without this, no setting has a cost. */
  settings?: string[];
};

// Every resource type of the program must be here.
const kinds: Record<string, Kind> = {
  'aws:apigatewayv2/api:Api': {
    price: ({ protocolType }) => (protocolType === 'HTTP' ? { config: 'HTTP', parts: ['HTTP API', 'Transfer out'] } : undefined),
    settings: ['name', 'description', 'protocolType', 'corsConfiguration', 'disableExecuteApiEndpoint', 'tags', 'version'],
  },
  'aws:lambda/function:Function': {
    price: (inputs) => {
      // Lambda's own defaults, when the program does not set them.
      const memoryMb = (inputs.memorySize as number | undefined) ?? 128;
      const ephemeralMb = (inputs.ephemeralStorage as { size?: number } | undefined)?.size ?? INCLUDED_EPHEMERAL_MB;
      const [processor] = (inputs.architectures as string[] | undefined) ?? ['x86_64'];
      return {
        config: `${processor}, ${memoryMb} MB, ${ephemeralMb} MB of /tmp`,
        workload: { memoryMb, ephemeralMb, arch: processor === 'arm64' ? 'Arm' : 'X86' },
        parts: ['Lambda requests', 'Lambda compute', 'Ephemeral storage'],
      };
    },
    settings: [
      'name', 'description', 'role', 'runtime', 'handler', 'code', 'sourceCodeHash', 'architectures', 'memorySize',
      'timeout', 'environment', 'ephemeralStorage.size', 'reservedConcurrentExecutions', 'tags',
    ],
  },
  'aws:cloudwatch/logGroup:LogGroup': {
    price: ({ retentionInDays, logGroupClass = 'STANDARD' }) => {
      // Logs that never expire cost more every month, so they have no monthly cost.
      if (!retentionInDays || (logGroupClass !== 'STANDARD' && logGroupClass !== 'INFREQUENT_ACCESS')) return undefined;
      return {
        config: `${retentionInDays} days, ${logGroupClass}`,
        workload: { retentionDays: retentionInDays as number, logClass: logGroupClass },
        parts: ['Logs'],
      };
    },
    settings: ['name', 'namePrefix', 'retentionInDays', 'logGroupClass', 'skipDestroy', 'tags'],
  },
  // API Gateway charges for requests, which the API pays, and not for its configuration. But a stage can also turn on
  // access logs and detailed metrics, which CloudWatch charges for.
  'aws:apigatewayv2/stage:Stage': {
    settings: [
      'apiId', 'name', 'description', 'autoDeploy', 'deploymentId', 'stageVariables', 'tags',
      'defaultRouteSettings.throttlingBurstLimit', 'defaultRouteSettings.throttlingRateLimit',
      'routeSettings.routeKey', 'routeSettings.throttlingBurstLimit', 'routeSettings.throttlingRateLimit',
    ],
  },
  'aws:apigatewayv2/integration:Integration': {},
  'aws:apigatewayv2/route:Route': {},
  'aws:lambda/permission:Permission': {},
  // IAM has no charge.
  'aws:iam/role:Role': {},
  'aws:iam/rolePolicy:RolePolicy': {},
};

// The values that turn a setting off: Lambda's SnapStart uses None, and its tracing uses PassThrough.
const OFF: unknown[] = [undefined, null, false, 'None', 'PassThrough'];

/** The paths of the settings that are on and not in `known`, such as `tracingConfig.mode`. */
function unknownSettings(value: unknown, known: string[], path = ''): string[] {
  if (OFF.includes(value) || known.includes(path)) return [];
  if (Array.isArray(value)) return value.flatMap((item) => unknownSettings(item, known, path));
  if (typeof value !== 'object') return [path];
  return Object.entries(value!).flatMap(([name, item]) => unknownSettings(item, known, path ? `${path}.${name}` : name));
}

const isFree = ({ type }: Resource) => kinds[type] !== undefined && !kinds[type].price;
const price = ({ type, inputs }: Resource) => kinds[type]?.price?.(inputs);
const notPriced = ({ type, inputs }: Resource) => {
  const known = kinds[type]?.settings;
  return known ? [...new Set(unknownSettings(inputs, known))] : [];
};

/** What a resource pays for, as if it received every request. */
function costs(resource: Resource, requests: number): [string, number][] {
  const { workload, parts = [] } = price(resource) ?? {};
  const model = architectures['HTTP API + Lambda']!({ ...defaults, ...workload, requests }, false);
  return parts.map((part) => {
    if (!(part in model)) throw new Error(`The cost model has no "${part}"`);
    return [part, model[part]!];
  });
}
const total = (resource: Resource, requests: number) => costs(resource, requests).reduce((sum, [, amount]) => sum + amount, 0);

export const monthlyInfra = (resources: Resource[], requests: number) =>
  resources.reduce((sum, resource) => sum + total(resource, requests), 0);

const SERVICES: Record<string, string> = { apigatewayv2: 'API Gateway', cloudwatch: 'CloudWatch', lambda: 'Lambda' };
const service = ({ type }: Resource) => {
  const name = type.split(/[:/]/)[1]!;
  return SERVICES[name] ?? name;
};
const DETAIL_REQUESTS = 1e6; // The volume of the table with every resource.
const DETAIL_LABEL = `${DETAIL_REQUESTS / 1e6}M requests`;
const key = (r: Resource) => `${r.type} ${r.name}`;
// The Lambda package is application code: it does not change what the resource costs.
const settings = ({ inputs: { code, sourceCodeHash, ...rest } }: Resource) => rest;
// The tolerance hides rounding: the same prices in another order can add up to a slightly different number.
const difference = (n: number) => (Math.abs(n) > 1e-9 ? `${n > 0 ? '+' : '-'}${usd(Math.abs(n))}` : usd(0));
const withoutPrice = (resources: Resource[]) =>
  resources.flatMap((r) => [
    ...(isFree(r) || price(r) ? [] : [`${r.name} (${r.type})`]),
    ...notPriced(r).map((setting) => `${setting} of ${r.name} (${r.type})`),
  ]);

/** `before` are the resources of the base branch. Without them, the report has only the current cost. */
export function infraReport(now: Resource[], before?: Resource[]) {
  const unpriced = withoutPrice(now);
  const unpricedBefore = withoutPrice(before ?? []);
  const old = new Map(before?.map((r) => [key(r), r]));
  const current = new Map(now.map((r) => [key(r), r]));

  const totalRow = '**Total per month (approx.)**';
  const volumes: [string, number][] = [['Idle', 0], [DETAIL_LABEL, DETAIL_REQUESTS], ['10M requests', 1e7]];
  const totals = (resources: Resource[]) => volumes.map(([, requests]) => monthlyInfra(resources, requests));
  /** A cost that says when something in it has no price. */
  const amount = (cost: number, resources: Resource[]) => {
    if (!withoutPrice(resources).length) return usd(cost);
    return resources.some(price) ? `${usd(cost)} + not priced` : 'not priced';
  };
  const [nowTotals, beforeTotals] = [totals(now), before && totals(before)];
  const nowCells = nowTotals.map((cost) => `**${amount(cost, now)}**`);
  const beforeCells = beforeTotals?.map((cost) => amount(cost, before!));
  const differences = beforeTotals && nowTotals.map((cost, i) => difference(cost - beforeTotals[i]!) + (unpriced.length || unpricedBefore.length ? ' + not priced' : ''));
  const services = Map.groupBy(now.filter((r) => !isFree(r) || notPriced(r).length), service);
  const summary = [
    ...[...services].sort(([a], [b]) => a.localeCompare(b)).map(([name, resources]) => [
      name,
      ...totals(resources).map((cost) => amount(cost, resources)),
    ]),
    [totalRow, ...nowCells],
    ...(beforeCells ? [['Before this PR', ...beforeCells], ['Difference', ...differences!]] : []),
  ];

  let changes = 0;
  const freeLast = (id: string) => Number(isFree((current.get(id) ?? old.get(id))!));
  const ids = [...new Map([...old, ...current]).keys()].sort((a, b) => freeLast(a) - freeLast(b) || a.localeCompare(b));
  const rows = ids.flatMap((id) => {
    const [was, is] = [old.get(id), current.get(id)];
    const change = !was ? 'added' : !is ? 'removed' : isDeepStrictEqual(settings(was), settings(is)) ? 'none' : 'changed';
    if (change !== 'none') changes++;
    const config = (r?: Resource) => {
      if (!r) return undefined;
      const missing = notPriced(r).map((setting) => `${setting} not priced`);
      return [isFree(r) ? '' : (price(r)?.config ?? 'not priced'), ...missing].filter(Boolean).join(', ');
    };
    const cost = (r?: Resource) => {
      if (!r) return '-';
      if (isFree(r)) return notPriced(r).length ? 'not priced' : 'free';
      return price(r) ? usd(total(r, DETAIL_REQUESTS)) : 'not priced';
    };
    const { name, type } = (is ?? was)!;
    const cells = [`\`${name}\``, type.replace(/^aws:(\w+)\/\w+:/, '$1.'), [...new Set([config(was), config(is)])].filter(Boolean).join(' → ')];
    const row = before ? [...cells, cost(was), cost(is), change === 'none' ? change : `**${change}**`] : [...cells, cost(is)];

    // One more row for each thing that the resource pays for.
    const [wasParts, isParts] = [was, is].map((r) => new Map(r && costs(r, DETAIL_REQUESTS)));
    const partCost = (parts: Map<string, number>, part: string) => (parts.has(part) ? usd(parts.get(part)!) : '-');
    const details = [...new Map([...wasParts!, ...isParts!]).keys()].map((part) => [
      `↳ ${part}`, '', '', ...(before ? [partCost(wasParts!, part), partCost(isParts!, part), ''] : [partCost(isParts!, part)]),
    ]);
    return [row, ...details];
  });
  const detail = volumes.findIndex(([, requests]) => requests === DETAIL_REQUESTS);
  rows.push([totalRow, '', '', ...(beforeCells ? [`**${beforeCells[detail]}**`, nowCells[detail]!, differences![detail]!] : [nowCells[detail]!])]);

  const paid = now.filter((r) => !isFree(r)).length;
  const markdown = [
    '### Monthly cost of the infrastructure',
    ...(unpriced.length
      ? [`**The total is incomplete.** Not priced: ${unpriced.join(', ')}. Classify each one in \`cost/infra.ts\`.`]
      : []),
    ...(unpricedBefore.length
      ? [`**The cost before this PR is incomplete, so the difference is not exact.** Not priced: ${unpricedBefore.join(', ')}.`]
      : []),
    ...(before ? [changes ? `Resources that this PR adds, changes or removes: ${changes}.` : 'This PR does not change the infrastructure or its cost.'] : []),
    table(['Service', ...volumes.map(([label]) => label)], summary),
    `**Resources declared: ${now.length}** (${paid} with a cost, ${now.length - paid} free). Costs at ${DETAIL_LABEL} a month:`,
    table(['Resource', 'Type', 'Configuration', ...(before ? ['Before', 'This PR', 'Change'] : ['Cost'])], rows, 3),
    '> [!IMPORTANT]\n> **The traffic is assumed:** requests, duration and response size. It matters most for the cost, and only ' +
      'measuring a real deployment can correct it.',
    '> [!NOTE]\n> **Two details are assumptions that we did not find confirmed by AWS:** that ephemeral storage is charged ' +
      'during cold starts, and the price of storing logs of the `INFREQUENT_ACCESS` class.',
    `An estimate, not a bill: list price in ${snapshot.region}, no free tier, prices from ${snapshot.fetched} and an ` +
      '[assumed workload](https://github.com/je-martinez/aws-cheapest-backend-ever/blob/main/docs/cost-model.md). ' +
      'It shows what the Pulumi program declares, not what is deployed in AWS. Amounts are rounded, so they may not add up exactly.' +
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
