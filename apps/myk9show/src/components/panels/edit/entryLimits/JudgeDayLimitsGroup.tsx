import { SHOW_EDIT_FOCUS_TARGETS } from '@/components/shows/showEditRoutes';
import { useState } from 'react';
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import { pluralize } from '@/utils/pluralize';
import { useStagedCard } from '../stagedCards';
import { LimitGroup } from './LimitGroup';
import { LimitRow } from './LimitRow';
import { limitTextToSave, trialLimitText } from '../trialEntryLimitText';
import { changedLimits } from './limitText';
import { useJudgeDayLimits, type JudgeDayLimit } from './useJudgeDayLimits';
import { useLimitDrafts } from './useLimitDrafts';

const JUDGE_LIMITS_HEADING_ID = SHOW_EDIT_FOCUS_TARGETS['judge-limits'];
const DEFAULT_ROW = 'default';

/** "Judges, per day": the show's number, then each judge once per day they judge. */
export function JudgeDayLimitsGroup({ showId }: { showId: string }) {
  const { rows, defaultLimit, isOnline, failed, save } = useJudgeDayLimits(showId);
  const { drafts, set, clear } = useLimitDrafts();
  // Each typed-in judge-day as it was read, so an unsaved box still counts if the rows go away.
  const [edited, setEdited] = useState<ReadonlyMap<string, JudgeDayLimit>>(() => new Map());

  const defaultDraft = drafts.get(DEFAULT_ROW);
  const defaultText = defaultDraft ?? trialLimitText(defaultLimit);
  const newDefault = defaultDraft === undefined ? defaultLimit : limitTextToSave(defaultDraft);
  const defaultChanged = defaultDraft !== undefined && newDefault !== defaultLimit;
  const stored = new Map(
    [...edited].map(([key, row]) => [key, (rows?.find(r => r.key === key) ?? row).own])
  );
  const changedDays = changedLimits(drafts, stored);
  const dirty = defaultChanged || changedDays.length > 0;

  const { cardRef } = useStagedCard({
    label: 'Judge limits',
    dirty,
    problem:
      dirty && (!isOnline || (changedDays.length > 0 && !rows))
        ? 'Connect to save judge limits.'
        : defaultChanged && newDefault === null
          ? 'Enter a limit for each judge, each day.'
          : null,
    save: async () => {
      await save({
        defaultLimit: defaultChanged ? newDefault : null,
        days: changedDays.map(([key, limit]) => {
          const row = edited.get(key)!;
          return { judgeId: row.judgeId, date: row.date, limit };
        }),
      });
      clear();
      setEdited(new Map());
    },
  });

  const dates = [...new Set((rows ?? []).map(row => row.date))];
  return (
    <LimitGroup title="Judges, per day" id={JUDGE_LIMITS_HEADING_ID} cardRef={cardRef}>
      {!isOnline && (
        <p className="py-2 text-sm text-muted-foreground">Connect to change judge limits.</p>
      )}
      {isOnline && failed && (
        <p role="alert" className="py-2 text-sm text-destructive">
          Couldn’t load the judge limits. Check your connection and try again.
        </p>
      )}
      <LimitRow
        label="Each judge, each day"
        detail="A grey box below uses this number. Type in a box to give that judge and day their own."
        value={defaultText}
        placeholder=""
        disabled={!isOnline || defaultLimit === null}
        onChange={text => set([[DEFAULT_ROW, text]])}
      />
      {isOnline && !failed && !rows && (
        <p className="py-2 text-sm text-muted-foreground">Loading judge limits…</p>
      )}
      {rows?.length === 0 && (
        <p className="py-2 text-sm text-muted-foreground">
          No judge has a class yet. Judges appear here once they are assigned.
        </p>
      )}
      {dates.map(date => (
        <div key={date}>
          <p className="pt-3 text-sm font-semibold text-primary">{formatWeekdayMonthDay(date)}</p>
          {rows!
            .filter(row => row.date === date)
            .map(row => (
              <LimitRow
                key={row.key}
                label={row.judgeName}
                ariaLabel={`Entry limit for ${row.judgeName} on ${formatWeekdayMonthDay(date)}`}
                detail={`${row.entries} ${pluralize(row.entries, 'entry', 'entries')}`}
                value={drafts.get(row.key) ?? trialLimitText(row.own)}
                placeholder={defaultText}
                disabled={!isOnline}
                onChange={text => {
                  set([[row.key, text]]);
                  setEdited(current => new Map(current).set(row.key, row));
                }}
              />
            ))}
        </div>
      ))}
    </LimitGroup>
  );
}
