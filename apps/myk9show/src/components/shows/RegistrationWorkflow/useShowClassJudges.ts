/**
 * MYK9-3430: who judges each class, for the class step.
 *
 * One read asks the server and the device together. The server's answer wins; offline, or when it
 * cannot be read, the replicated class rows answer (they carry confirmed judge names, MYK9-494), so
 * a desk entry without signal still shows them. A class neither can answer for is `undefined`:
 * unread, never "no judge".
 */
import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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

interface JudgeRead {
  /** Null when the server has never answered. */
  server: Awaited<ReturnType<typeof fetchShowJudgeNameParts>>;
  device: Map<string, ClassJudge | null>;
}

export function useShowClassJudges(showId: string) {
  const client = useQueryClient();
  const queryKey = [...queryKeys.showJudges(showId), 'by-class'];
  const { data, isFetching, refetch } = useQuery({
    queryKey,
    queryFn: async (): Promise<JudgeRead> => {
      const [server, device] = await Promise.all([
        fetchShowJudgeNameParts(showId),
        readReplicatedJudges(),
      ]);
      // A failed re-read keeps the last good answer.
      return { server: server ?? client.getQueryData<JudgeRead>(queryKey)?.server ?? null, device };
    },
    enabled: !!showId,
    // Run while offline too, so the failure is reported and the device can answer.
    networkMode: 'always',
    retry: false,
    // A judge changed since the last visit must not sit behind a five-minute cache.
    refetchOnMount: 'always',
  });

  const judgeOf = useCallback(
    (classId: string): ClassJudgeState => {
      if (!data?.server) return data?.device.get(classId);
      const parts = data.server.get(classId);
      const name = `${parts?.firstName ?? ''} ${parts?.lastName ?? ''}`.trim();
      return parts && name ? { key: parts.personId, name } : null;
    },
    [data]
  );

  const failed = data?.server === null;
  return {
    judgeOf,
    failed: failed && !isFetching,
    retrying: failed && isFetching,
    retry: () => void refetch(),
  };
}
