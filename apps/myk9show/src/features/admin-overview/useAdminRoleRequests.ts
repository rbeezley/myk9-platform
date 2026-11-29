/**
 * Role requests for the dashboard's "Needs a look" list.
 *
 * Online-only admin read, outside the offline-first scope. The Role Requests page
 * keeps its own local-state load; this feeds the derived triage list only.
 */
import { useQuery } from '@tanstack/react-query';
import { getAllRoleRequests } from '@/services/database/role-requests';

export const adminRoleRequestsKey = ['admin', 'role-requests'] as const;

export function useAdminRoleRequests() {
  return useQuery({
    queryKey: adminRoleRequestsKey,
    queryFn: getAllRoleRequests,
    // The app refetches nothing on window focus; match the dashboard's 60 s.
    refetchInterval: 60_000,
  });
}
