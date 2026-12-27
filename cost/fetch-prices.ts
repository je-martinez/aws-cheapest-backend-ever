// Writes cost/prices.json from the AWS Price List bulk files: public URLs, no AWS account and no credentials.
// `pnpm cost:prices` takes the latest prices. Review the diff, units included. Then copy the new
// `pnpm cost` output to docs/cost-model.md, and update the totals in the text of that document and in README.md.
import { writeFileSync } from 'node:fs';

const HOST = 'https://pricing.us-east-1.amazonaws.com';
const REGION = 'us-east-1';

// Each name is what cost/model.ts uses; each value is the `usagetype` in the price list of that service.
const wanted: Record<string, Record<string, string>> = {
  AWSLambda: {
    requestArm: 'Request-ARM',
    requestX86: 'Request',
    gbSecondArm: 'Lambda-GB-Second-ARM',
    gbSecondX86: 'Lambda-GB-Second',
    ephemeralGbSecondArm: 'Lambda-Storage-GB-Second-ARM',
    ephemeralGbSecondX86: 'Lambda-Storage-GB-Second',
    provisionedConcurrencyArm: 'Lambda-Provisioned-Concurrency-ARM',
    webRequest: 'Lambda-Web-Request-ARM',
    webCpuSecond: 'Lambda-Web-vCPU-Second-ARM',
    webGbSecond: 'Lambda-Web-Memory-GB-Second-ARM',
    freeRequests: 'Global-Request',
    freeGbSeconds: 'Global-Lambda-GB-Second',
  },
  AmazonApiGateway: { httpApiRequest: 'USE1-ApiGatewayHttpRequest' },
  AmazonCloudWatch: {
    logIngestion: 'DataProcessing-Bytes',
    logIngestionInfrequent: 'USE1-DataProcessingIA-Bytes',
    logStorage: 'TimedStorage-ByteHrs',
    freeLogIngestion: 'Global-DataProcessing-Bytes',
    freeLogStorage: 'Global-TimedStorage-ByteHrs',
  },
  AWSDataTransfer: { transferOut: 'DataTransfer-Out-Bytes', freeTransferOut: 'Global-DataTransfer-Out-Bytes' },
  AmazonCloudFront: {
    cdnRequest: 'US-Requests-HTTPS-Proxy',
    cdnTransferOut: 'US-DataTransfer-Out-Bytes',
    freeCdnRequests: 'Global-Requests-Tier1',
    freeCdnTransferOut: 'Global-DataTransfer-Out-Bytes',
  },
  AmazonLightsail: { smallestServerHour: 'USE1-BundleUsage:0.5GB' },
};

async function getJson(url: string): Promise<any> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

async function fetchService([service, names]: [string, Record<string, string>]) {
  const { currentVersion } = await getJson(`${HOST}/offers/v1.0/aws/${service}/index.json`);
  // CloudFront is global: it has one file for all locations.
  const region = service === 'AmazonCloudFront' ? '' : `${REGION}/`;
  const url = `${HOST}/offers/v1.0/aws/${service}/${currentVersion}/${region}index.json`;
  const list = await getJson(url);

  const prices = Object.entries(names).map(([name, usagetype]) => {
    const products = Object.values<any>(list.products).filter((p) => p.attributes.usagetype === usagetype);
    if (products.length !== 1) throw new Error(`${service} ${usagetype}: expected 1 product, found ${products.length}`);
    const { sku } = products[0];
    const terms = Object.values<any>(list.terms.OnDemand[sku]);
    if (terms.length !== 1) throw new Error(`${service} ${usagetype}: expected 1 price, found ${terms.length}`);
    const tiers = Object.values<any>(terms[0].priceDimensions)
      .map((d) => ({
        unit: d.unit,
        from: Number(d.beginRange),
        to: d.endRange === 'Inf' ? null : Number(d.endRange),
        usd: Number(d.pricePerUnit.USD),
      }))
      .sort((a, b) => a.from - b.from);
    if (tiers.some((t) => ![t.from, t.to ?? 0, t.usd].every(Number.isFinite))) {
      throw new Error(`${service} ${usagetype}: a price or a tier limit is not a number`);
    }
    return [name, { sku, usagetype, tiers }];
  });
  return { source: [service, { published: list.publicationDate, url }], prices };
}

const services = await Promise.all(Object.entries(wanted).map(fetchService));
const snapshot = {
  region: REGION,
  fetched: new Date().toISOString().slice(0, 10),
  sources: Object.fromEntries(services.map((s) => s.source)),
  prices: Object.fromEntries(services.flatMap((s) => s.prices)),
};
writeFileSync(new URL('prices.json', import.meta.url), `${JSON.stringify(snapshot, null, 2)}\n`);
