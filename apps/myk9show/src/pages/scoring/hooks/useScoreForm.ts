/**
 * The paper score form's values, and what happens when the saved score changes under an open
 * form (MYK9-3761). The form keeps what it loaded while the save goes against the current row,
 * so without this a form left open would overwrite a newer score from another device.
 */
import { useState } from 'react';
import { formatMsAsMSSCC } from '@/lib/format/searchTime';
import type { ScoringEntry } from '../types';
import { digitsToSeconds, type PaperResult, type SessionSettings } from '../paper-scoring-types';

const RESULT_TO_PAPER_RESULT: Record<string, PaperResult> = {
  Qualified: 'Q',
  'Not Qualified': 'NQ',
  Absent: 'ABS',
  Excused: 'EX',
  Disqualified: 'DQ',
  Withdrawn: 'EX',
};

interface FormValues {
  result: PaperResult | null;
  timeDigits: string;
  faults: number;
  reason: string;
}

/** A score as stored, comparable between the row and what the form saves. */
function scoreKey(
  result: PaperResult | null | undefined,
  milliseconds: number,
  faults: number,
  reason: string
): string {
  return result ? [result, milliseconds, faults, reason].join('|') : '';
}

function savedKey(entry: ScoringEntry): string {
  const saved = entry.result;
  if (!saved) return '';
  return scoreKey(
    RESULT_TO_PAPER_RESULT[saved.qualification],
    saved.time,
    saved.faults,
    saved.reason ?? ''
  );
}

function valuesFor(entry: ScoringEntry, settings: SessionSettings): FormValues {
  const saved = entry.result;
  const savedResult = saved ? RESULT_TO_PAPER_RESULT[saved.qualification] : undefined;
  return {
    result: savedResult ?? (settings.preFill === 'none' ? null : settings.preFill),
    timeDigits: saved?.time && saved.time > 0 ? formatMsAsMSSCC(saved.time) : '',
    faults: saved?.faults ?? 0,
    reason: saved?.reason ?? '',
  };
}

function sameValues(a: FormValues, b: FormValues): boolean {
  return (
    a.result === b.result &&
    a.timeDigits === b.timeDigits &&
    a.faults === b.faults &&
    a.reason === b.reason
  );
}

export function useScoreForm(entry: ScoringEntry, settings: SessionSettings) {
  const [values, setValues] = useState(() => valuesFor(entry, settings));
  // The score the form's values were read from, or last saved as.
  const [loaded, setLoaded] = useState(() => ({
    key: savedKey(entry),
    values: valuesFor(entry, settings),
  }));
  const [submittedKey, setSubmittedKey] = useState<string | null>(null);
  const [reloadedNotice, setReloadedNotice] = useState(false);

  const currentKey = savedKey(entry);
  const changed = currentKey !== loaded.key;
  const ownSave = changed && currentKey === submittedKey;
  const untouched = sameValues(values, loaded.values);
  const takeSaved = () => {
    const next = valuesFor(entry, settings);
    setValues(next);
    setLoaded({ key: currentKey, values: next });
  };
  // Adjusted during render, React's pattern for state derived from a changed prop.
  if (ownSave) {
    setLoaded({ key: currentKey, values });
  } else if (changed && untouched) {
    takeSaved();
    setReloadedNotice(true);
  }

  return {
    ...values,
    /** A newer score arrived over typed values: nothing saves until the person chooses. */
    conflict: changed && !ownSave && !untouched,
    /** An untouched form was just refilled with a newer score. */
    reloadedNotice,
    set: (patch: Partial<FormValues>) => setValues(current => ({ ...current, ...patch })),
    /** Call with exactly what is sent to be saved ('' and 0 for a clear). */
    markSubmitted: (result: PaperResult | null, timeDigits = '', faults = 0, reason = '') =>
      setSubmittedKey(
        scoreKey(result, Math.round(digitsToSeconds(timeDigits) * 1000), faults, reason)
      ),
    takeSaved: () => {
      takeSaved();
      setReloadedNotice(false);
    },
    keepTyped: () => setLoaded({ key: currentKey, values: valuesFor(entry, settings) }),
  };
}
