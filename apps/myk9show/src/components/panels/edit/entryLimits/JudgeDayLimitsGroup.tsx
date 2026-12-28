import { SHOW_EDIT_FOCUS_TARGETS } from '@/components/shows/showEditRoutes';
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import { pluralize } from '@/utils/pluralize';
import { useStagedCard } from '../stagedCards';
import { LimitGroup } from './LimitGroup';
import { LimitRow } from './LimitRow';
import { limitTextToSave, trialLimitText } from '../trialEntryLimitText';
import { changedLimits } from './limitText';
import { useJudgeDayLimits } from './useJudgeDayLimits';
import { useLimitDrafts } from './useLimitDrafts';

const JUDGE_LIMITS_HEADING_ID = SHOW_EDIT_FOCUS_TARGETS['judge-limits'];
const DEFAULT_ROW = 'default';

/** "Judges, per day": the show's number, then each judge once per day they judge. */
export function JudgeDayLimitsGroup({ showId }: { showId: string }) {
  const { rows, defaultLimit, isOnline, failed, save } = useJudgeDayLimits(showId);
  const { drafts, set, drop, clear } = useLimitDrafts();
  const defaultDraft = drafts.get(DEFAULT_ROW);
  const defaultText = defaultDraft ?? trialLimitText(defaultLimit);
  const newDefault = defaultDraft === undefined ? defaultLimit : limitTextToSave(defaultDraft);
  const defaultChanged = defaultDraft !== undefined && newDefault !== defaultLimit;
  // A draft exists only for a box that differs from what was stored as it was typed, so offline,
  // with the rows gone, every draft is a real change. With them, a removed judge-day drops out.
  const changedDays = rows
    ? changedLimits(drafts, new Map(rows.map(row => [row.key, row.own])))
    : [...drafts.keys()].filter(key => key !== DEFAULT_ROW);
  const dirty = defaultChanged || changedDays.length > 0;

  const { cardRef } = useStagedCard({
    label: 'Judge limits',
    dirty,
    problem:
      dirty && (!isOnline || (!rows && changedDays.length > 0))
        ? 'Connect to save judge limits.'
        : defaultChanged && newDefault === null
          ? 'Enter a limit for each judge, each day.'
          : null,
    save: async () => {
      await save({
        defaultLimit: defaultChanged ? newDefault : null,
        days: (rows ?? []).flatMap(row => {
          const text = drafts.get(row.key);
          const limit = text === undefined ? row.own : limitTextToSave(text);
          return limit === row.own ? [] : [{ judgeId: row.judgeId, date: row.date, limit }];
        }),
      });
      clear();
    },
  });

  // A box put back to its stored number is not a change.
  const type = (key: string, text: string, stored: number | null) => {
    if (limitTextToSave(text) === stored) drop(key);
    else set([[key, text]]);
  };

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
        onChange={text => type(DEFAULT_ROW, text, defaultLimit)}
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
                onChange={text => type(row.key, text, row.own)}
              />
            ))}
        </div>
      ))}
    </LimitGroup>
  );
}
