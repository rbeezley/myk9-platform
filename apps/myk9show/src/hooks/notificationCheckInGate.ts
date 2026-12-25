import type { QueryClient } from '@tanstack/react-query';
import { buildCheckInReminderPayload, type NotificationPayload } from '@myk9/notifications';
import { createSelfCheckinBatchLoader } from '@/hooks/queries/selfCheckinBatch';
import { selfCheckinKeys } from '@/hooks/queries/selfCheckinRefresh';
import type { ShowEntry } from '@/store/entry-store-types';

const loadSelfCheckin = createSelfCheckinBatchLoader();

/**
 * The server refuses a self check-in the show has turned off, so anything but a
 * clear yes (also a failed or offline read) means no reminder (MYK9-800).
 */
async function canSelfCheckIn(queryClient: QueryClient, classId: string): Promise<boolean> {
  try {
    return await queryClient.fetchQuery({
      queryKey: selfCheckinKeys.forClass(classId),
      queryFn: () => loadSelfCheckin(classId),
      staleTime: 5 * 60 * 1000,
    });
  } catch {
    return false;
  }
}

/**
 * "Check in now" for each of these entries still unchecked, only where the class
 * takes self check-in (MYK9-3508).
 */
export async function deliverCheckInReminders(input: {
  queryClient: QueryClient;
  classId: string;
  className: string;
  entries: readonly ShowEntry[];
  dogNames: ReadonlyMap<string, string>;
  actionUrl: string;
  deliver: (payload: NotificationPayload) => void;
  /** Read again after the setting arrives: a reminder never crosses to another user. */
  userIdRef: { readonly current: string | null };
}): Promise<void> {
  const due = input.entries.filter(
    entry => !entry.checkInStatus || entry.checkInStatus === 'no-status'
  );
  if (due.length === 0) return;
  const userId = input.userIdRef.current;
  if (!(await canSelfCheckIn(input.queryClient, input.classId))) return;
  if (input.userIdRef.current !== userId) return;
  for (const entry of due) {
    const reminder = buildCheckInReminderPayload({
      dogName: input.dogNames.get(entry.dogId) ?? 'Your dog',
      className: input.className,
    });
    reminder.actionUrl = input.actionUrl;
    input.deliver(reminder);
  }
}
