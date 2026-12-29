/** The page that the server hands out now, as it is written. Null when it cannot be read. */
export async function servedPage(): Promise<string | null> {
  try {
    const page = await fetch('/', { cache: 'no-cache', signal: AbortSignal.timeout(10_000) });
    return page.ok ? await page.text() : null;
  } catch {
    return null;
  }
}
