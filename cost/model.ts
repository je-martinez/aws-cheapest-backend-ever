// The monthly cost model. The assumptions and their limits are explained in docs/cost-model.md.
import snapshot from './prices.json' with { type: 'json' };

export const { prices } = snapshot;
type PriceName = keyof typeof prices;

export const HOURS = 730; // An average month, as in the AWS Pricing Calculator.
export const KB_PER_GB = 1024 ** 2;
export const INCLUDED_EPHEMERAL_MB = 512; // Free with every function, and also the size that Lambda uses by default.

export const defaults = {
  requests: 0, // The report sets it; its volumes are in cost/report.ts.
  retryRate: 0.01, // Extra requests sent by clients. API Gateway and function URLs do not retry.
  durationMs: 50,
  coldStartRate: 0.01,
  initMs: 500, // Billed since August 2025.
  memoryMb: 256,
  arch: 'Arm' as 'Arm' | 'X86',
  ephemeralMb: INCLUDED_EPHEMERAL_MB,
  responseKb: 2, // Body and headers.
  logKb: 0.5, // START, END and REPORT lines. The application logs nothing itself.
  retentionDays: 7,
  logClass: 'STANDARD' as 'STANDARD' | 'INFREQUENT_ACCESS',
  webMemoryGb: 0.29, // What AWS assumes for an API backend in its Web Functions pricing example 2.
};
export type Workload = typeof defaults;
export type Costs = Record<string, number>;

/** The price of a quantity across its volume tiers, after the free quantity. */
export function charge(name: PriceName, quantity: number, free?: PriceName): number {
  const billable = Math.max(0, quantity - (free ? prices[free].tiers[0]!.to! : 0));
  return prices[name].tiers.reduce(
    (usd, tier) => usd + Math.max(0, Math.min(billable, tier.to ?? Infinity) - tier.from) * tier.usd,
    0,
  );
}

const total = (w: Workload) => w.requests * (1 + w.retryRate);

function lambda(w: Workload, free: boolean): Costs {
  const seconds = (total(w) * (w.durationMs + w.coldStartRate * w.initMs)) / 1000;
  return {
    'Lambda requests': charge(`request${w.arch}`, total(w), free ? 'freeRequests' : undefined),
    'Lambda compute': charge(`gbSecond${w.arch}`, (seconds * w.memoryMb) / 1024, free ? 'freeGbSeconds' : undefined),
    'Ephemeral storage': charge(`ephemeralGbSecond${w.arch}`, (seconds * (w.ephemeralMb - INCLUDED_EPHEMERAL_MB)) / 1024),
  };
}

function logs(w: Workload, free: boolean): Costs {
  const gb = (total(w) * w.logKb) / KB_PER_GB;
  // CloudWatch bills storage on compressed logs, at 0.15 bytes for each byte.
  const stored = gb * 0.15 * (w.retentionDays / 30);
  return {
    Logs:
      charge(w.logClass === 'STANDARD' ? 'logIngestion' : 'logIngestionInfrequent', gb, free ? 'freeLogIngestion' : undefined) +
      charge('logStorage', stored, free ? 'freeLogStorage' : undefined),
  };
}

const responseGb = (w: Workload) => (total(w) * w.responseKb) / KB_PER_GB;
const transfer = (w: Workload, free: boolean): Costs => ({
  'Transfer out': charge('transferOut', responseGb(w), free ? 'freeTransferOut' : undefined),
});

// `free` applies only the always-free allowances, as if no other workload in the account used them.
export const architectures: Record<string, (w: Workload, free: boolean) => Costs> = {
  'HTTP API + Lambda': (w, free) => ({
    'HTTP API': charge('httpApiRequest', total(w)), // Responses are under 512 KB, so each one is a single unit.
    ...lambda(w, free),
    ...transfer(w, free),
    ...logs(w, free),
  }),
  'Function URL + Lambda': (w, free) => ({ ...lambda(w, free), ...transfer(w, free), ...logs(w, free) }),
  'CloudFront + function URL': (w, free) => ({
    'CloudFront requests': charge('cdnRequest', total(w), free ? 'freeCdnRequests' : undefined),
    ...lambda(w, free),
    'Transfer out': charge('cdnTransferOut', responseGb(w), free ? 'freeCdnTransferOut' : undefined),
    ...logs(w, free),
  }),
  // shortcut: one environment runs all month if there is any traffic, model the idle time when it can be measured
  'Lambda Web Function': (w, free) => ({
    Requests: charge('webRequest', total(w)),
    // As if the handler used all the CPU that Lambda gives it: one vCPU for each 1,769 MB.
    'Active CPU': charge('webCpuSecond', ((total(w) * w.durationMs) / 1000) * Math.min(1, w.memoryMb / 1769)),
    Memory: w.requests ? charge('webGbSecond', w.webMemoryGb * HOURS * 3600) : 0,
    ...transfer(w, free),
    ...logs(w, free),
  }),
  'Lightsail server, 0.5 GB': () => ({ Server: charge('smallestServerHour', HOURS) }),
};

export function monthly(name: string, workload: Partial<Workload>, free = false): number {
  const costs = architectures[name]!({ ...defaults, ...workload }, free);
  return Object.values(costs).reduce((a, b) => a + b, 0);
}

export const SEARCH_LIMIT = 1e9;

/**
 * Requests per month from which `a`, cheaper at first, costs at least as much as `b`, at list price.
 * Undefined if `a` is still cheaper at SEARCH_LIMIT. Throws if `a` is not cheaper at first.
 */
export function breakEven(a: string, b: string): number | undefined {
  let low = 1;
  let high = SEARCH_LIMIT;
  const reached = (requests: number) => monthly(a, { requests }) >= monthly(b, { requests });
  if (reached(low)) throw new Error(`${a} is not cheaper than ${b} at 1 request a month`);
  if (!reached(high)) return undefined;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (reached(middle)) high = middle;
    else low = middle;
  }
  return high;
}
