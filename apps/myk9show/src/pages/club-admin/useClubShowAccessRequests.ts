/**
 * State for club-routed secretary requests (MYK9-571), shown in the requests card above the
 * Members list (MYK9-2364): the pending-requests query, the approve/deny mutations and the
 * deny-note handler.
 */
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  approveClubRoleRequest,
  denyClubRoleRequest,
  listClubRoleRequests,
} from '@/services/database/role-requests';
import { notifications } from '@/lib/notifications';
import { queryKeys } from '@/lib/queryClient';

export function useClubShowAccessRequests(
  clubId: string | undefined,
  reportMutationFailure: (what: string, error: unknown) => void
) {
  const queryClient = useQueryClient();

  // Pending club-scoped secretary requests. A failed fetch does not block the rest of the page:
  // it says so inline.
  const roleRequestsQuery = useQuery({
    queryKey: ['club-role-requests', clubId],
    queryFn: () => listClubRoleRequests(clubId!),
    enabled: !!clubId,
    // An inbox: requests arrive while the admin is elsewhere.
    refetchOnMount: 'always',
  });

  // Defense in depth (MYK9-571 round 3, P3-5): the RPC's own WHERE clause
  // already filters to status='pending', but the badge/heading here should
  // not depend SOLELY on that — if a future change to the RPC ever widened
  // it (e.g. to also return reviewed requests for a history view), this
  // filter keeps the count and the "who is still waiting" list correct
  // without a client-side change.
  const pendingRoleRequests = useMemo(
    () => (roleRequestsQuery.data ?? []).filter(request => request.status === 'pending'),
    [roleRequestsQuery.data]
  );

  // Approving routes through grant_club_secretary (same permission_audit_log
  // row as a direct appointment), so both the requests list and the
  // appointee list need invalidating.
  const approveRoleRequestMutation = useMutation({
    mutationFn: (requestId: string) => approveClubRoleRequest(requestId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['club-role-requests', clubId] });
      queryClient.invalidateQueries({ queryKey: ['club-show-managers', clubId] });
      queryClient.invalidateQueries({ queryKey: queryKeys.clubOfficials(clubId) });
      notifications.success('Request approved. They can now run this club’s shows.');
    },
    onError: error =>
      reportMutationFailure("We couldn't approve that request. Please try again.", error),
  });

  const denyRoleRequestMutation = useMutation({
    mutationFn: ({ requestId, note }: { requestId: string; note?: string }) =>
      denyClubRoleRequest(requestId, note ?? null),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['club-role-requests', clubId] });
      notifications.success('Request denied.');
    },
    onError: error =>
      reportMutationFailure("We couldn't deny that request. Please try again.", error),
  });

  // NOT collapsed to `mutate({ requestId, note })` (flagged as a dead
  // conditional in review, MYK9-571 round 2 P3-2): this app builds with
  // `exactOptionalPropertyTypes: true`, under which an object literal
  // carrying an explicit `note: undefined` does not satisfy `note?: string`
  // — the key must be OMITTED, not present-with-undefined. Verified by
  // reverting to the one-line form and confirming `pnpm typecheck` fails
  // with TS2379 before restoring this.
  const handleDenyRequest = (requestId: string, note?: string) => {
    denyRoleRequestMutation.mutate(note !== undefined ? { requestId, note } : { requestId });
  };

  // Bundled as one object so the card can spread it straight onto ClubShowAccessRequests.
  return {
    roleRequestsProps: {
      requests: pendingRoleRequests,
      unavailable: roleRequestsQuery.isError,
      onRetry: () => void roleRequestsQuery.refetch(),
      onApprove: (requestId: string) => approveRoleRequestMutation.mutate(requestId),
      onDeny: handleDenyRequest,
      isSaving: approveRoleRequestMutation.isPending || denyRoleRequestMutation.isPending,
    },
  };
}
