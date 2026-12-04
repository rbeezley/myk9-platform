import { useCallback, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  confirmSharedHandlerGroup,
  loadConfirmedSharedHandlers,
} from '@/services/database/showCloseNotes';

/**
 * MYK9-2704: the groups of dogs the secretary confirmed share one handler on purpose, as
 * signatures (`handlerClashSignature`). Online-only staff data: a read that has not answered
 * (loading, offline, failed) is "none confirmed", so the Finish line errs toward showing a pair
 * rather than hiding one.
 */
export function useConfirmedSharedHandlers(showId: string | undefined) {
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ['confirmed-shared-handlers', showId] as const, [showId]);
  const query = useQuery({
    queryKey,
    queryFn: () => loadConfirmedSharedHandlers(showId as string),
    enabled: !!showId,
  });
  const mutation = useMutation({
    // Online-only: offline it fails at once with a message, never queues for a later reconnect.
    networkMode: 'always',
    mutationFn: (signature: string) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('You are offline. Confirm again once the connection is back.');
      }
      return confirmSharedHandlerGroup(showId as string, signature);
    },
    onSuccess: next => queryClient.setQueryData(queryKey, next),
  });
  const confirmed = useMemo(() => new Set(query.data ?? []), [query.data]);
  const confirm = useCallback((signature: string) => mutation.mutateAsync(signature), [mutation]);
  return {
    confirmed,
    confirm,
    confirming: mutation.isPending,
    error:
      mutation.isError && typeof mutation.variables === 'string'
        ? {
            signature: mutation.variables,
            message: mutation.error instanceof Error ? mutation.error.message : 'Try again.',
          }
        : null,
  };
}
