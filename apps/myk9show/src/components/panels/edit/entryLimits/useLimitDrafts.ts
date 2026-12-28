import { useCallback, useState } from 'react';

/** What has been typed into a set of limit boxes and not yet saved, by row id. */
export function useLimitDrafts() {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(() => new Map());
  const set = useCallback((entries: ReadonlyArray<[string, string]>) => {
    setDrafts(current => new Map([...current, ...entries]));
  }, []);
  const drop = useCallback((id: string) => {
    setDrafts(current => new Map([...current].filter(([key]) => key !== id)));
  }, []);
  const clear = useCallback(() => setDrafts(new Map()), []);
  return { drafts, set, drop, clear };
}
