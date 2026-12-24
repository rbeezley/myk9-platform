/** jsdom has no Cache Storage; this holds what a test puts in it. */
export function fakeCacheStorage(): CacheStorage {
  const entries = new Map<string, Response>();
  const cache = {
    put: async (key: string, value: Response) => void entries.set(key, value),
    // A real cache hands out a fresh body each time.
    match: async (key: string) => entries.get(key)?.clone(),
    delete: async (key: string) => entries.delete(key),
  };
  return { open: async () => cache } as unknown as CacheStorage;
}
