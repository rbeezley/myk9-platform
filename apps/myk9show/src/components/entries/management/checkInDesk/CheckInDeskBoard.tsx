import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Search, Undo2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { SearchBar } from '@/components/common/SearchBar';
import { ListResultLine } from '@/components/list-toolkit';
import { useElementWidth } from '@/hooks/useElementWidth';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePublishedHeightVar } from '@/hooks/usePublishedHeightVar';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { EntryFormsViewSwitch } from '../EntryFormsViewSwitch';
import { CheckInDeskDetail } from './CheckInDeskDetail';
import { CheckInDeskList, type CheckInDeskListRow } from './CheckInDeskList';
import { CheckInDeskProgress } from './CheckInDeskProgress';
import { CheckInDeskDayPicker, CheckInDeskFilterSwitch } from './CheckInDeskToolbar';
import { DeskPullDialogs } from './DeskPullDialogs';
import {
  buildDeskDays,
  deskDayName,
  deskDayTitle,
  isViewingToday,
  rowsOnDay,
  tallyDay,
  tallyDogs,
} from './checkInDeskDay';
import {
  filterCheckInDesk,
  groupCheckInDeskDogs,
  readCheckInFilter,
  writeCheckInFilter,
  type CheckInDeskFilter,
} from './checkInDeskModel';
import { deskOwedForms, deskOwedLines, type DeskOwedLine } from './deskAmountOwed';
import { classIdsOnDay } from './firstClassForExhibitor';
import type { PeopleRosterClassInfo, PeopleRosterPerson } from './peopleRoster';
import type { EntriesRefresh } from './entriesRefresh';
import { useCheckInDeskActions } from './useCheckInDeskActions';
import { useDeskPull } from './useDeskPull';

/** Below this much room (sidebar already taken out) the list and the exhibitor take turns. */
const SPLIT_MIN_WIDTH = 720;
const EXHIBITOR_NOUN = ['exhibitor', 'exhibitors'] as const;
/** Where the desk's own bar pins: under the app header, and from `lg` under the show's too. */
const STICKY_TOP =
  'top-[var(--app-top-inset,3rem)] lg:top-[calc(var(--app-top-inset,3rem)+var(--show-header-h,0px)+3rem)]';

function owedSummary(lines: readonly DeskOwedLine[]): string | null {
  const [first, ...rest] = lines;
  if (!first) return null;
  return rest.length === 0 && first.label.startsWith('Owes') ? first.label : 'Balance due';
}

interface CheckInDeskBoardProps {
  showId: string;
  entries: readonly EntryManagementEntry[];
  classes: readonly PeopleRosterClassInfo[];
  people: PeopleRosterPerson[];
  now: Date;
  onRefreshEntries?: EntriesRefresh | undefined;
}

/**
 * The desk once its data is read: exhibitors on one side, the chosen one on the other.
 *
 * INTENT: search takes focus on open and comes back after an exhibitor is done, except on a touch
 * screen, where it would raise the keyboard over the list.
 */
export function CheckInDeskBoard({
  showId,
  entries,
  classes,
  people,
  now,
  onRefreshEntries,
}: CheckInDeskBoardProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ subject: string; ids: readonly string[] } | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ target: 'search' | 'check-in' } | null>(null);
  const { ref: boardRef, width } = useElementWidth<HTMLDivElement>();
  const barRef = useRef<HTMLDivElement>(null);
  usePublishedHeightVar(barRef, '--desk-bar-h');
  const searchRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  // A touch screen would raise its keyboard over the list, so focus is offered, not forced.
  const touch = useMediaQuery('(pointer: coarse)');
  const split = width === null || width >= SPLIT_MIN_WIDTH;

  const { busyIds, error, errorIds, notice, setStatus } = useCheckInDeskActions(onRefreshEntries);
  const rowsByEntryId = useMemo(
    () => new Map(people.flatMap(person => person.classRows.map(row => [row.entryId, row]))),
    [people]
  );
  const pull = useDeskPull(entryId => rowsByEntryId.get(entryId), onRefreshEntries);
  const owedForms = useMemo(() => deskOwedForms(entries), [entries]);
  const dayClassIds = useMemo(() => classIdsOnDay(classes, now), [classes, now]);
  const days = useMemo(() => buildDeskDays(classes, now), [classes, now]);
  const day = pickedDay && days.all.includes(pickedDay) ? pickedDay : days.fallback;
  const viewingToday = isViewingToday(days, day);
  const filter = viewingToday ? readCheckInFilter(searchParams) : 'all';
  const tally = useMemo(() => tallyDay(people, days, day), [day, days, people]);
  // Every dog still waiting today, across all exhibitors, for the "what is left" line (MYK9-2963).
  const dogsWaitingToday = useMemo(
    () =>
      people.flatMap(person =>
        groupCheckInDeskDogs(person).filter(dog => dog.pendingEntryIds.length > 0)
      ).length,
    [people]
  );

  // The day's exhibitors are the list; a search looks through everyone entered on the show.
  const onDay = useMemo(() => {
    const running = people.filter(person => rowsOnDay(person.classRows, days, day).length > 0);
    return running.length > 0 ? running : people;
  }, [day, days, people]);
  const matching = (text: string, view: CheckInDeskFilter) => {
    const found = filterCheckInDesk(text.trim() ? people : onDay, text, view);
    if (view !== 'checked-in') return found;
    return found.filter(person => {
      const own = tallyDogs(rowsOnDay(person.classRows, days, day));
      return own.total > 0 && own.in === own.total;
    });
  };
  const visible = matching(search, filter);
  const counts = {
    all: onDay.length,
    'not-checked-in': matching('', 'not-checked-in').length,
    'checked-in': matching('', 'checked-in').length,
  };
  const listRows: CheckInDeskListRow[] = visible.map(person => ({
    person,
    tally: tallyDogs(rowsOnDay(person.classRows, days, day)),
    owed: owedSummary(deskOwedLines(owedForms, person.id)),
  }));
  const selected = people.find(person => person.id === selectedId) ?? null;
  const showDetail = !split && detailOpen && selected !== null;

  useEffect(() => {
    if (!focusRequest) return;
    if (focusRequest.target === 'search') {
      searchRef.current?.querySelector('input')?.focus();
    } else {
      detailRef.current
        ?.querySelector<HTMLButtonElement>('[data-checkin-primary]:not(:disabled)')
        ?.focus();
    }
  }, [focusRequest]);

  useEffect(() => {
    if (showDetail) boardRef.current?.scrollIntoView?.({ block: 'start' });
  }, [boardRef, showDetail, selectedId]);

  const onSearch = (text: string) => {
    setSearch(text);
    if (!text.trim()) return;
    const found = matching(text, filter);
    setSelectedId(found.length === 1 ? found[0]!.id : null);
  };

  const onSearchKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const at = visible.findIndex(person => person.id === selectedId);
      const next = at < 0 ? 0 : at + (event.key === 'ArrowDown' ? 1 : -1);
      const person = visible[Math.max(0, Math.min(visible.length - 1, next))];
      if (person) setSelectedId(person.id);
    } else if (event.key === 'Enter') {
      const person = selected ?? (visible.length === 1 ? visible[0] : undefined);
      if (!person) return;
      event.preventDefault();
      setSelectedId(person.id);
      setDetailOpen(true);
      setFocusRequest({ target: 'check-in' });
    }
  };

  // Any other write retires the last Undo, so it can only take back the check-in just made.
  const write: typeof setStatus = (...args) => {
    setUndo(null);
    return setStatus(...args);
  };

  const onCheckIn = async (
    subject: string,
    ids: readonly string[],
    line: string,
    finishes: boolean
  ) => {
    const applied = await write(subject, ids, 'checked-in', line);
    if (applied.length === 0) return;
    setUndo({ subject, ids: applied });
    if (!finishes || applied.length !== ids.length) return;
    // The exhibitor is done: ready for the next one in line.
    setSearch('');
    setDetailOpen(false);
    if (!touch) setFocusRequest({ target: 'search' });
  };

  const undoCheckIn = () => {
    if (!undo) return;
    // Only what is still merely checked in: ringside may have moved a run on since.
    const ids = undo.ids.filter(id => {
      const row = rowsByEntryId.get(id);
      return (
        row?.deskStatusEditable &&
        (row.checkInStatus === 'checked-in' || row.checkInStatus === 'no-status')
      );
    });
    void write(undo.subject, ids, 'no-status', `Check-in undone for ${undo.subject}.`);
  };

  const backToList = (focusSearch: boolean) => {
    setDetailOpen(false);
    if (focusSearch) setFocusRequest({ target: 'search' });
  };

  const setFilter = (next: CheckInDeskFilter) =>
    setSearchParams(previous => writeCheckInFilter(previous, next), { replace: true });

  const detail = selected && (
    <CheckInDeskDetail
      // A fresh panel per exhibitor: an opened "View all days" never carries over.
      key={`${selected.id}:${day ?? ''}`}
      showId={showId}
      person={selected}
      days={days}
      day={day}
      dayClassIds={dayClassIds}
      owedLines={deskOwedLines(owedForms, selected.id)}
      dogsWaitingToday={dogsWaitingToday}
      busyIds={busyIds}
      errorIds={errorIds}
      error={error}
      setStatus={write}
      onCheckIn={(...args) => void onCheckIn(...args)}
      pull={pull}
    />
  );

  return (
    <div
      ref={boardRef}
      className="scroll-mt-[calc(var(--app-top-inset,3rem)+var(--show-header-h,0px)+3rem)] space-y-2"
    >
      <h2 className="sr-only">Check-in desk</h2>
      {!showDetail && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <EntryFormsViewSwitch showId={showId} current="check-in" />
          <CheckInDeskProgress tally={tally} className="flex-1 basis-72" />
          {day && <CheckInDeskDayPicker days={days} day={day} onSelect={setPickedDay} />}
        </div>
      )}
      {day && day !== days.today && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted px-3 py-2 text-sm">
          <p>
            You are looking at <strong>{deskDayName(day)}</strong>. The check-in buttons work on the
            day of the class.
          </p>
          {days.today && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => setPickedDay(null)}
            >
              Back to today
            </Button>
          )}
        </div>
      )}

      <div ref={barRef} className={cn('sticky z-10 space-y-2 bg-background py-2', STICKY_TOP)}>
        {showDetail ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 gap-1.5"
              onClick={() => backToList(false)}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              All exhibitors
            </Button>
            <p className="min-w-0 flex-1 basis-28 text-xs text-muted-foreground">
              {day && (
                <span className="block whitespace-nowrap font-semibold text-foreground">
                  {deskDayTitle(day, days.today)}
                </span>
              )}
              {tally.total > 0 && `${tally.in} of ${tally.total} dogs in`}
            </p>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-11 w-11"
              aria-label="Search exhibitors"
              onClick={() => backToList(true)}
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <div ref={searchRef} className="min-w-0 flex-1 basis-64" onKeyDown={onSearchKeyDown}>
              <SearchBar
                value={search}
                onChange={onSearch}
                placeholder="Search name, dog, armband"
                size="sm"
                autoFocus={!touch}
              />
            </div>
            {viewingToday && (
              <CheckInDeskFilterSwitch filter={filter} counts={counts} onSelect={setFilter} />
            )}
          </div>
        )}
        <div className={cn('flex items-center gap-2 sm:flex-wrap', !notice && 'sr-only')}>
          <p
            role="status"
            aria-live="polite"
            className="min-w-0 text-sm font-medium"
            data-testid="check-in-result"
          >
            {notice ?? ''}
          </p>
          {notice && undo && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11 shrink-0 gap-1.5"
              onClick={undoCheckIn}
            >
              <Undo2 className="h-4 w-4" aria-hidden="true" />
              Undo
            </Button>
          )}
        </div>
      </div>

      {!showDetail && (
        <ListResultLine
          shown={visible.length}
          total={onDay.length}
          noun={EXHIBITOR_NOUN}
          filtered={filter !== 'all' || search.trim() !== ''}
          onShowAll={() => {
            setFilter('all');
            setSearch('');
          }}
        />
      )}

      {people.length === 0 ? (
        <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          No exhibitors are entered for this show yet.
        </div>
      ) : showDetail ? (
        <div ref={detailRef}>{detail}</div>
      ) : (
        <div className={cn(split && 'grid grid-cols-[minmax(15rem,20rem)_minmax(0,1fr)] gap-4')}>
          <div
            className={cn(
              split &&
                'sticky max-h-[calc(100dvh-var(--app-top-inset,3rem)-var(--desk-bar-h)-1rem)] self-start overflow-y-auto top-[calc(var(--app-top-inset,3rem)+var(--desk-bar-h))] lg:max-h-[calc(100dvh-var(--app-top-inset,3rem)-var(--show-header-h,0px)-3rem-var(--desk-bar-h)-1rem)] lg:top-[calc(var(--app-top-inset,3rem)+var(--show-header-h,0px)+3rem+var(--desk-bar-h))]'
            )}
          >
            {visible.length === 0 ? (
              <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                No exhibitors match this view.
              </div>
            ) : (
              <CheckInDeskList
                rows={listRows}
                selectedId={selectedId}
                onSelect={id => {
                  setSelectedId(id);
                  setDetailOpen(true);
                }}
              />
            )}
          </div>
          {split && (
            <div ref={detailRef} className="min-w-0">
              {detail ?? (
                <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                  <p className="font-medium text-foreground">Who is at the table?</p>
                  <p>Type a name, dog or armband number, or pick from the list.</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <DeskPullDialogs pull={pull} />
    </div>
  );
}
