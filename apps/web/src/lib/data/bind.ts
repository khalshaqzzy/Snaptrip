import {
  EndpointRegistry,
  type Endpoint,
  type EndpointInput,
  type EndpointOutput,
  type SnaptripDataProvider,
} from '@snaptrip/shared';

type Registry = typeof EndpointRegistry;
export type EndpointHandlers = {
  [N in keyof Registry]: {
    [M in keyof Registry[N]]: (
      input: EndpointInput<Registry[N][M]>,
    ) => EndpointOutput<Registry[N][M]> | Promise<EndpointOutput<Registry[N][M]>>;
  };
};

/** Creates provider methods from the registry; `call` sees each endpoint and its raw input. */
export function bindEndpoints(
  call: (name: string, endpoint: Endpoint, input: unknown) => Promise<unknown>,
  events: SnaptripDataProvider['runs']['events'],
): SnaptripDataProvider {
  const provider: Record<string, Record<string, unknown>> = {};
  for (const [namespace, group] of Object.entries(EndpointRegistry)) {
    provider[namespace] = Object.fromEntries(
      Object.entries(group as Record<string, Endpoint>).map(([method, endpoint]) => [
        method,
        (input: unknown) => call(`${namespace}.${method}`, endpoint, input),
      ]),
    );
  }
  provider.runs!.events = events;
  return provider as unknown as SnaptripDataProvider;
}
