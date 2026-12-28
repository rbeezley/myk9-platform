/** MYK9-3705: the display name of the judge a per-judge code belongs to, or null. */
export async function readJudgeName(
  read: () => Promise<{ data: unknown; error: unknown }>
): Promise<string | null> {
  try {
    const { data, error } = await read();
    if (error || !data || typeof data !== 'object') return null;
    const { first_name, last_name } = data as { first_name?: unknown; last_name?: unknown };
    const name = [first_name, last_name]
      .filter((part): part is string => typeof part === 'string')
      .join(' ')
      .trim();
    return name || null;
  } catch {
    return null;
  }
}
