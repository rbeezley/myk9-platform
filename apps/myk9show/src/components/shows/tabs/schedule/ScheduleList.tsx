import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Search } from 'lucide-react';
import { GuestExportButton, ListEmptyState, ListSearchField } from '@/components/list-toolkit';
import { ViewSwitch } from '@/components/common/ViewSwitch';
import { Switch } from '@/components/ui/switch';
import { CLASS_EXPORT_HEADERS, classExportRows } from '@/components/classes/classesExport';
import { usePageExportAction } from '@/features/actions/pageEditTarget';
import { calendarDayInZone } from '@/pages/MyEntriesPage/modules/showPastInZones';
import { exportRowsCsv } from '@/utils/downloadCsv';
import { formatRingLabel } from '@/utils/ringLabel';
import { trialLabelFor, type ClassInfo } from '../classInfo';
import { ScheduleClassRow } from './ScheduleClassRow';
import { ScheduleElementCard } from './ScheduleElementCard';
import {
  buildSchedule,
  compareScheduleClasses,
  defaultDayIndex,
  judgeOfClass,
  searchClasses,
} from './scheduleModel';
import { akcRegistry, scheduleNames, type RegistryOf } from './scheduleNames';
import { dayLabel, scheduleStatusText } from './scheduleText';

const CLASS_NOUN = ['class', 'classes'] as const;

interface ScheduleListProps {
  showId: string;
  classes: ClassInfo[];
  hasUserEntries: boolean;
  dogNamesByClassId: ReadonlyMap<string, readonly string[]>;
  registryOf?: RegistryOf;
}

const countLabel = (count: number) => `${count} ${count === 1 ? 'class' : 'classes'}`;

/** The exhibitor's schedule: one day and trial at a time, and a search over all of them. */
export function ScheduleList({
  showId,
  classes,
  hasUserEntries,
  dogNamesByClassId,
  registryOf = akcRegistry,
}: ScheduleListProps) {
  const { search } = useLocation();
  const [query, setQuery] = useState('');
  const [mineOnly, setMineOnly] = useState(false);
  const [dayKey, setDayKey] = useState<string>();
  const [trialId, setTrialId] = useState<string>();

  const mine = mineOnly && hasUserEntries;
  const shown = useMemo(
    () => (mine ? classes.filter(c => c.userHasEntry) : classes),
    [classes, mine]
  );
  const days = useMemo(
    () => buildSchedule(shown, classes, registryOf),
    [shown, classes, registryOf]
  );
  const names = useMemo(() => scheduleNames(classes, registryOf), [classes, registryOf]);
  const matches = useMemo(
    () =>
      query.trim()
        ? searchClasses(shown, query, names, dogNamesByClassId).sort(
            (a, b) =>
              (a.trialDate ?? '').localeCompare(b.trialDate ?? '') ||
              compareScheduleClasses(a, b, registryOf)
          )
        : null,
    [shown, query, names, dogNamesByClassId, registryOf]
  );

  const today = calendarDayInZone(new Date(), classes[0]?.trialTimezone || 'America/Chicago');
  const day = days.find(d => d.date === dayKey) ?? days[defaultDayIndex(days, today)];
  const trial = day?.trials.find(t => t.id === trialId) ?? day?.trials[0];

  const exported = matches ?? shown;
  const exportClasses = () => {
    exportRowsCsv(
      'classes',
      CLASS_EXPORT_HEADERS,
      classExportRows(
        exported.map(cls => ({
          ...cls,
          // The names on screen, so two that differ there differ in the file too.
          level: [cls.level, names.extra(cls)].filter(Boolean).join(' '),
          trialLabel: trialLabelFor({ trialDate: cls.trialDate, trialName: names.trial(cls) }),
          status: scheduleStatusText(cls),
        }))
      )
    );
  };
  usePageExportAction({ id: 'classes', enabled: exported.length > 0, run: exportClasses });

  const trialDetails = (
    <Link
      to={{ search, hash: '#trials' }}
      replace
      className="ml-auto inline-flex min-h-11 items-center text-sm font-semibold text-primary"
    >
      Trial details
      <ChevronRight aria-hidden="true" className="h-4 w-4" />
    </Link>
  );

  if (classes.length === 0) {
    return (
      <div className="flex flex-col">
        {trialDetails}
        <ListEmptyState
          icon={Search}
          noun={CLASS_NOUN}
          filtered={false}
          onShowAll={() => setQuery('')}
          description="Classes for this show haven't been set up yet."
          action={null}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ListSearchField
        alwaysOpen
        value={query}
        onChange={setQuery}
        placeholder={`Search ${countLabel(classes.length)} or a judge`}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        {hasUserEntries && (
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
            <Switch checked={mine} onCheckedChange={setMineOnly} />
            Mine only
          </label>
        )}
        <GuestExportButton enabled={exported.length > 0} onExport={exportClasses} />
        {trialDetails}
      </div>

      {matches ? (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            {countLabel(matches.length)} across the show
          </p>
          {matches.length > 0 && (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card px-4">
              {matches.map(cls => {
                const judge = judgeOfClass(cls);
                return (
                  <ScheduleClassRow
                    key={cls.id}
                    showId={showId}
                    cls={cls}
                    title={`${cls.element} ${names.level(cls)}`}
                    details={[
                      dayLabel((cls.trialDate ?? '').slice(0, 10)),
                      names.trial(cls),
                      formatRingLabel(cls.ring),
                      judge ? `Judge ${judge.name}` : null,
                    ]}
                    dogNames={dogNamesByClassId.get(cls.id) ?? []}
                  />
                );
              })}
            </ul>
          )}
        </>
      ) : !day || !trial ? (
        <p className="text-sm text-muted-foreground">You have no classes in this show.</p>
      ) : (
        <>
          {days.length > 1 && (
            <ViewSwitch
              label="Day"
              options={days.map(d => ({
                id: d.date,
                label: d.label,
                detail: countLabel(d.classCount),
              }))}
              value={day.date}
              onChange={setDayKey}
            />
          )}
          {day.trials.length > 1 && (
            <div>
              <ViewSwitch
                label="Trial"
                options={day.trials.map(t => ({ id: t.id, label: t.label }))}
                value={trial.id}
                onChange={setTrialId}
              />
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            {[day.label, trial.label, trial.judges.trialLine].filter(Boolean).join(' · ')}
          </p>
          {trial.elements.map((element, index) => (
            <ScheduleElementCard
              // Another trial starts with its own cards, not the last one's open and shut.
              key={`${trial.id}|${element.element}`}
              showId={showId}
              element={element}
              judges={trial.judges}
              names={names}
              dogNamesByClassId={dogNamesByClassId}
              defaultOpen={index < 2}
            />
          ))}
        </>
      )}
    </div>
  );
}
