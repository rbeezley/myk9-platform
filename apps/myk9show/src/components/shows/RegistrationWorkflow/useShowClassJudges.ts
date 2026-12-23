/**
 * MYK9-3430: who judges each class, for the class step.
 *
 * The device's replicated class rows answer at once (they carry confirmed judge names, MYK9-494), so
 * a desk entry on weak or no signal still shows them; the server's answer wins when it arrives. A
 * class neither can answer for is `undefined`: unread, never "no judge".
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

/** Run offline too, and look again on every visit: a judge can change between visits. */
const ALWAYS_READ = { networkMode: 'always', retry: false, refetchOnMount: 'always' } as const;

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
    ...ALWAYS_READ,
  });
  const device = useQuery({
    queryKey: [...queryKeys.showJudges(showId), 'device'],
    queryFn: readReplicatedJudges,
    enabled: !!showId,
    ...ALWAYS_READ,
  });

  const answered = server.data;
  const saved = device.data;
  const judgeOf = useCallback(
    (classId: string): ClassJudgeState => {
      if (!answered) return saved?.get(classId);
      const parts = answered.get(classId);
      const name = `${parts?.firstName ?? ''} ${parts?.lastName ?? ''}`.trim();
      return parts && name ? { key: parts.personId, name } : null;
    },
    [answered, saved]
  );

  // A retry with nothing cached reads as pending again, so count past errors too.
  const failed = server.isError || (!answered && server.errorUpdateCount > 0);
  return {
    judgeOf,
    failed: failed && !server.isFetching,
    retrying: failed && server.isFetching,
    retry: () => {
      void server.refetch();
      void device.refetch();
    },
  };
}
