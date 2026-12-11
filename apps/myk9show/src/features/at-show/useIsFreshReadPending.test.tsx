import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useIsFreshReadPending } from './useIsFreshReadPending';

const never = () => new Promise<never>(() => {});

function setup(queryKey: readonly string[]) {
  const client = new QueryClient();
  void client.prefetchQuery({ queryKey, queryFn: never });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

describe('useIsFreshReadPending (MYK9-2940)', () => {
  let client: QueryClient | undefined;
  afterEach(() => {
    client?.clear();
  });

  it('waits on an in-flight class-list read while a pass runs and no cards show', () => {
    const s = setup(['at-show', 'classlist', 'show-1']);
    client = s.client;
    const { result } = renderHook(() => useIsFreshReadPending('show-1', true, true), {
      wrapper: s.wrapper,
    });
    expect(result.current).toBe(true);
  });

  it('keeps a proven-empty picker on screen through a class-list re-read', () => {
    const s = setup(['at-show', 'classlist', 'show-1']);
    client = s.client;
    const { result } = renderHook(() => useIsFreshReadPending('show-1', true, true, true), {
      wrapper: s.wrapper,
    });
    expect(result.current).toBe(false);
  });

  it('still waits on judge assignments for a proven-empty class list', () => {
    const s = setup(['at-show', 'judge-assignments', 'show-1']);
    client = s.client;
    const { result } = renderHook(() => useIsFreshReadPending('show-1', true, true, true), {
      wrapper: s.wrapper,
    });
    expect(result.current).toBe(true);
  });
});
