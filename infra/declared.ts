import * as pulumi from '@pulumi/pulumi';

export type Resource = { type: string; name: string; inputs: Record<string, unknown>; provider: string | undefined };

/** Runs the program against Pulumi's mocks: no CLI, no emulator and no AWS. `program` is the URL of its index.ts. */
export async function declared(program: string, stack: string, region: string) {
  const resources: Resource[] = [];
  pulumi.runtime.setAllConfig({ 'aws-cheapest-backend-ever:region': region });
  await pulumi.runtime.setMocks(
    {
      newResource: ({ type, name, inputs, provider }) => {
        resources.push({ type, name, inputs, provider });
        return { id: `${name}-id`, state: { ...inputs, arn: `arn:${name}`, executionArn: `arn:${name}`, apiEndpoint: 'https://api' } };
      },
      call: ({ inputs }) => inputs,
    },
    'aws-cheapest-backend-ever',
    stack,
  );
  const exported = (await import(program)) as Record<string, pulumi.Output<string> | string>;
  const outputs = await new Promise<Record<string, string>>((resolve) => {
    pulumi.all({ ...exported }).apply((o) => resolve(o as Record<string, string>));
  });
  await pulumi.runtime.disconnect();
  for (const { inputs } of resources) {
    if (inputs.code) inputs.code = await (inputs.code as pulumi.asset.FileArchive).path;
  }
  return { resources: resources.filter((r) => r.type !== 'pulumi:providers:aws'), outputs };
}
