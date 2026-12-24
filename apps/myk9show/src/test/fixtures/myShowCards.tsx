/**
 * Renders each show as its full card (dog cards and class rows), the way the
 * Today section shows it. Upcoming shows on My Shows are rows with one line
 * per dog (MYK9-3433 step 4b), so a test of the card itself renders it here
 * rather than through the list, which would fold an upcoming show into a row.
 */
import React from 'react';
import { NOW } from '@/test/fixtures/myShowsFixtures';
import {
  buildShowGroupIndex,
  groupEntriesByShow,
} from '@/pages/MyEntriesPage/modules/groupEntriesByShow';
import { MyShowGroupCard } from '@/pages/MyEntriesPage/modules/MyShowGroup';
import type { MyShowsListProps } from '@/pages/MyEntriesPage/modules/MyShowsList';
import { useMyShowJudges } from '@/pages/MyEntriesPage/modules/useMyShowJudges';

export function MyShowCards({
  filteredEntries,
  allOrders,
  source,
  selfCheckinByClassId,
  seenResultReleaseKeys,
  dayCheckInInPanel,
  onCheckInDay,
  onOpenCheckIn,
  onOpenEdit,
  onOpenReceipts,
  onLeaveClass,
  onClassChanged,
  onResultRevealClick,
  now = NOW,
}: MyShowsListProps) {
  const groups = React.useMemo(() => groupEntriesByShow(filteredEntries), [filteredEntries]);
  const index = React.useMemo(
    () => buildShowGroupIndex(allOrders ?? filteredEntries),
    [allOrders, filteredEntries]
  );
  const targets = React.useMemo(
    () =>
      groups
        .filter(group => group.showId && !group.isShowUnreadable)
        .map(group => ({
          showId: group.showId,
          classIds: group.dogs.flatMap(dog =>
            dog.classes.map(cls => cls.classId).filter((id): id is string => Boolean(id))
          ),
        })),
    [groups]
  );
  const judgeByClassId = useMyShowJudges(targets);
  return (
    <ul>
      {groups.map(group => (
        <li key={group.key}>
          <MyShowGroupCard
            group={group}
            allOrders={index.get(group.key)?.orders ?? group.orders}
            onlinePayments={undefined}
            source={source}
            now={now}
            selfCheckinByClassId={selfCheckinByClassId}
            judgeByClassId={judgeByClassId}
            seenResultReleaseKeys={seenResultReleaseKeys}
            dayCheckInInPanel={dayCheckInInPanel}
            onCheckInDay={onCheckInDay}
            onOpenCheckIn={onOpenCheckIn}
            onOpenEdit={onOpenEdit}
            onOpenReceipts={onOpenReceipts}
            onLeaveClass={onLeaveClass}
            onClassChanged={onClassChanged}
            onResultRevealClick={onResultRevealClick}
          />
        </li>
      ))}
    </ul>
  );
}
