let resolver: (url: string) => string | undefined = () => undefined;

/** Lets a provider without a file server supply its own images. */
export function setMediaResolver(fn: (url: string) => string | undefined): void {
  resolver = fn;
}

export function mediaUrl(url: string): string {
  return resolver(url) ?? url;
}
