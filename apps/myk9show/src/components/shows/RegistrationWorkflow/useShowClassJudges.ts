/**
 * MYK9-3430: who judges each class, for the class step.
 *
 * The server's answer wins when it arrives. Offline, or when the read fails, the replicated class
 * rows answer (they carry confirmed judge names, MYK9-494), so a desk entry without signal still
 * shows them. A class neither can answer for is `undefined`: unread, never "no judge".
 */
import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { fetchShowJudgeNameParts } from '@/services/database/_shared/judgeNamesByClass';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import type { ClassJudge, ClassJudgeState } from '@/features/_shared/judgePlacement';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';

async function readReplicatedJudges(): Promise<Map<string, ClassJudge | null>> {
  const judges = new Map<string, ClassJudge | null>();
  const result = await replicatedClassesTable.getAllWithStatus();
  if (!result.ok) return judges;
  for (const row of result.rows) {
    const name = row.judgeName?.trim();
    if (name && !isUnsetJudgeName(name)) judges.set(row.id, { key: row.judgeId || name, name });
    else if (row.judgeResolved === true) judges.set(row.id, null);
  }
  return judges;
}

export function useShowClassJudges(showId: string) {
  const server = useQuery({
    queryKey: [...queryKeys.showJudges(showId), 'by-class'],
    // Thrown, so a failed re-read keeps the last good answer.
    queryFn: async () => {
      const judges = await fetchShowJudgeNameParts(showId);
      if (!judges) throw new Error('Judge names could not be read');
      return judges;
    },
    enabled: !!showId,
    // Run while offline too, so the failure is reported and the replica can answer.
    networkMode: 'always',
    retry: false,
    // A judge changed since the last visit must not sit behind a five-minute cache.
    refetchOnMount: 'always',
  });
  // Keyed on the failure count, so every failed read (and retry) looks at the device again.
  const device = useQuery({
    queryKey: [...queryKeys.showJudges(showId), 'device', server.errorUpdateCount],
    queryFn: readReplicatedJudges,
    enabled: !!showId,
    networkMode: 'always',
    retry: false,
    refetchOnMount: 'always',
  });
  // A retry with nothing cached reads as pending again, so count past errors too.
  const failed = server.isError || (!server.data && server.errorUpdateCount > 0);
  const replica = device.data;

  const answered = server.data ?? null;
  const judgeOf = useCallback(
    (classId: string): ClassJudgeState => {
      if (!answered) return replica?.get(classId);
      const parts = answered.get(classId);
      const name = `${parts?.firstName ?? ''} ${parts?.lastName ?? ''}`.trim();
      return parts && name ? { key: parts.personId, name } : null;
    },
    [answered, replica]
  );

  return {
    judgeOf,
    failed: failed && !server.isFetching,
    retrying: failed && server.isFetching,
    retry: () => void server.refetch(),
  };
}
