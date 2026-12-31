import { useEffect, useRef } from 'react';

/**
 * Reads again when the report's own source rows change (another desk recorded something),
 * before Print (Codex 4869 r2). Skips the first render, which the mount read already covers.
 */
export function useRefetchOnChange(
  sourceKey: unknown,
  active: boolean,
  refetch: () => unknown
): void {
  const lastSource = useRef(sourceKey);
  useEffect(() => {
    if (lastSource.current === sourceKey) return;
    lastSource.current = sourceKey;
    if (active) void refetch();
  }, [active, sourceKey, refetch]);
}
