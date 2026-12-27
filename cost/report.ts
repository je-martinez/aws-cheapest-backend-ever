// Prints the tables of docs/cost-model.md. test/cost.test.ts checks that the document has this exact output.
import { fileURLToPath } from 'node:url';
import { architectures, breakEven, charge, defaults, HOURS, monthly, SEARCH_LIMIT } from './model.ts';

export const usd = (n: number) => (n > 0 && n < 0.005 ? '<$0.01' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const millions = (n: number | undefined) => (n ? `${(n / 1e6).toFixed(1)}M` : `none below ${(SEARCH_LIMIT / 1e6).toLocaleString('en-US')}M`);
/** A Markdown table. The columns after the first `text` ones are aligned to the right. */
export const table = (head: string[], rows: string[][], text = 1) =>
  [head, head.map((_, i) => (i < text ? '---' : '---:')), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

const names = Object.keys(architectures);
const current = 'HTTP API + Lambda';
const volumes: [string, number][] = [['Idle', 0], ['1k', 1e3], ['100k', 1e5], ['1M', 1e6], ['10M', 1e7]];

export function report(): string {
  const totals = (free: boolean) =>
    table(['Requests/month', ...volumes.map(([v]) => v)], names.map((n) => [n, ...volumes.map(([, requests]) => usd(monthly(n, { requests }, free)))]));

  const parts = volumes.map(([, requests]) => architectures[current]!({ ...defaults, requests }, false));
  const breakdown = table(
    ['HTTP API + Lambda', ...volumes.map(([v]) => v)],
    Object.keys(parts[0]!).map((part) => [part, ...parts.map((p) => usd(p[part]!))]),
  );

  const durations = [10, 50, 200];
  const memory = table(
    ['Lambda compute, 1M requests', ...durations.map((d) => `${d} ms`)],
    ([[128, 'Arm'], [256, 'Arm'], [256, 'X86'], [512, 'Arm'], [1024, 'Arm']] as const).map(([memoryMb, arch]) => [
      `${memoryMb} MB, ${arch === 'Arm' ? 'arm64' : 'x86_64'}`,
      ...durations.map((durationMs) =>
        usd(architectures[current]!({ ...defaults, requests: 1e6, memoryMb, arch, durationMs }, false)['Lambda compute']!),
      ),
    ]),
  );

  const server = 'Lightsail server, 0.5 GB';
  const web = 'Lambda Web Function';
  const breakEvens = table(
    ['Costs the same at list price', 'Requests/month'],
    [
      [`${current} = ${server}`, millions(breakEven(current, server))],
      [`Function URL + Lambda = ${server}`, millions(breakEven('Function URL + Lambda', server))],
      [`${current} = ${web}`, millions(breakEven(current, web))],
      [`Function URL + Lambda = ${web}`, millions(breakEven('Function URL + Lambda', web))],
    ],
  );

  const abuse = table(
    ['Sustained for a month', current, 'Function URL + Lambda'],
    [10, 100, 10_000].map((rps) => {
      const requests = rps * HOURS * 3600;
      const cost = (n: string) => usd(monthly(n, { requests, retryRate: 0 }));
      return [`${rps.toLocaleString('en-US')} requests/s`, cost(current), cost('Function URL + Lambda')];
    }),
  );
  const provisioned = charge('provisionedConcurrencyArm', (defaults.memoryMb / 1024) * HOURS * 3600);

  return [
    '### List price, no free tier', totals(false),
    '### With the always-free allowances', totals(true),
    '### What the current architecture pays for', breakdown,
    '### Memory, duration and processor', memory,
    '### Break-even', breakEvens,
    '### Cost of abuse', abuse,
    '### Fixed cost avoided',
    `One provisioned concurrency unit of ${defaults.memoryMb} MB, always on, before any request: ${usd(provisioned)} a month.`,
  ].join('\n\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(report());
