import { useCallback, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useIsOnline } from '@/hooks/useNetworkStatus';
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
  const online = useIsOnline();
  const mutation = useMutation({
    // Online-only: when the connection is gone this fails now instead of pausing and running
    // later on reconnect (the app default is networkMode 'online').
    networkMode: 'always',
    mutationFn: (signature: string) => confirmSharedHandlerGroup(showId as string, signature),
    onSuccess: next => queryClient.setQueryData(queryKey, next),
  });
  const confirmed = useMemo(() => new Set(query.data ?? []), [query.data]);
  const confirm = useCallback((signature: string) => mutation.mutateAsync(signature), [mutation]);
  return {
    confirmed,
    confirm,
    confirming: mutation.isPending,
    /** True while the device has no connection; confirming needs one. */
    offline: !online,
    /** The group whose save failed, so only that group shows the error. */
    errorSignature: mutation.isError ? mutation.variables : null,
    error: mutation.error instanceof Error ? mutation.error.message : null,
  };
}
