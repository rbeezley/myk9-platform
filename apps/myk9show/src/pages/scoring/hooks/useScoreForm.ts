/**
 * The paper score form's values, and what happens when the saved score changes under an open
 * form (MYK9-3761). The form keeps what it loaded while the save goes against the current row,
 * so without this a form left open would overwrite a newer score from another device.
 *
 * The page says when its own write is in flight (`writing`: nothing is compared) and when one
 * has landed (`revision`: the form takes the saved row). Every other change to the saved score
 * came from somewhere else; nothing here guesses which save was whose.
 */
import { useState } from 'react';
import { formatMsAsMSSCC } from '@/lib/format/searchTime';
import type { ScoringEntry } from '../types';
import type { PaperResult, SessionSettings } from '../paper-scoring-types';

/** The page's own writes, as an open form needs to know them. */
export interface OwnWrites {
  writing: boolean;
  revision: number;
}

export const NO_OWN_WRITES: OwnWrites = { writing: false, revision: 0 };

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

export function useScoreForm(
  entry: ScoringEntry,
  settings: SessionSettings,
  { writing, revision }: OwnWrites = NO_OWN_WRITES
) {
  const stamp = entry.scoreStamp ?? JSON.stringify(entry.result ?? null);
  const [values, setValues] = useState(() => valuesFor(entry, settings));
  // The saved score the form was filled from.
  const [loaded, setLoaded] = useState(() => ({
    stamp,
    revision,
    values: valuesFor(entry, settings),
  }));
  const [reloadedNotice, setReloadedNotice] = useState(false);

  const ownWriteLanded = revision !== loaded.revision;
  const changed = !writing && stamp !== loaded.stamp;
  const untouched = sameValues(values, loaded.values);
  const takeSaved = (notice: boolean) => {
    const next = valuesFor(entry, settings);
    setValues(next);
    setLoaded({ stamp, revision, values: next });
    setReloadedNotice(notice);
  };
  // Adjusted during render, React's pattern for state derived from a changed prop.
  if (ownWriteLanded) takeSaved(false);
  else if (changed && untouched) takeSaved(true);

  return {
    ...values,
    /** A newer score arrived over typed values: nothing saves or clears until a choice. */
    conflict: changed && !ownWriteLanded && !untouched,
    /** An untouched form was just refilled with a newer score. */
    reloadedNotice,
    set: (patch: Partial<FormValues>) => {
      setValues(current => ({ ...current, ...patch }));
      setReloadedNotice(false);
    },
    takeSaved: () => takeSaved(false),
    keepTyped: () => setLoaded({ stamp, revision, values: valuesFor(entry, settings) }),
  };
}
