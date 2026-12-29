import { useState } from 'react';
import { Check, Plus } from 'lucide-react';

import { Input } from '@/components/ui/input';
import type { ListedJudge } from '@/features/judges/listedJudges';
import { judgeMatchesSearch } from '@/features/judges/qualifiedJudges';
import { cn } from '@/lib/utils';

export interface ChooserJudge {
  id: string;
  name: string;
  /** Entries on the days concerned, against the daily limit. */
  figures: ReadonlyArray<{ text: string; over: boolean }>;
}

const ROW =
  'flex min-h-11 w-full items-center justify-between gap-3 border-b px-4 py-1.5 text-left';

/** Picks one judge on this show, or searches every qualified judge to add one. */
export function AssignJudgesChooser({
  judges,
  others,
  status,
  picked,
  removeValue,
  canRemove,
  onPick,
  onAdd,
}: {
  judges: readonly ChooserJudge[];
  /** Qualified judges not on the show. */
  others: readonly ListedJudge[];
  status: 'loading' | 'error' | 'ready';
  picked: string | null;
  /** What `onPick` is given for "Remove the judge". */
  removeValue: string;
  canRemove: boolean;
  /** `null` drops the pick. */
  onPick: (judgeId: string | null) => void;
  onAdd: (judgeId: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');

  // Removing a judge needs no judge list, so it stays offered when the list cannot load.
  const listReady = status === 'ready';

  if (adding && listReady) {
    const found = others.filter(judge => judgeMatchesSearch(judge.name, judge.numbers, query));
    return (
      <div className="space-y-2">
        <Input
          autoFocus
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="Search by name or number"
          aria-label="Search by name or number"
        />
        <div className="max-h-40 overflow-y-auto rounded-xl border">
          {found.map(judge => (
            <button
              key={judge.id}
              type="button"
              className={cn(ROW, 'last:border-b-0')}
              onClick={() => {
                onAdd(judge.id);
                setAdding(false);
                setQuery('');
              }}
            >
              <span className="font-medium">{judge.name}</span>
              <span className="text-right text-sm text-muted-foreground">{judge.credential}</span>
            </button>
          ))}
          {found.length === 0 && (
            <p className="px-4 py-2 text-sm text-muted-foreground">
              No other qualified judge found.
            </p>
          )}
        </div>
        <button
          type="button"
          className="min-h-11 font-semibold text-primary"
          onClick={() => setAdding(false)}
        >
          Back to judges on this show
        </button>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border shadow-md">
      <p className="border-b bg-muted px-4 py-1.5 text-sm font-medium text-muted-foreground">
        Judges on this show
      </p>
      <div className="max-h-40 overflow-y-auto sm:max-h-56">
        {!listReady && (
          <p className="border-b px-4 py-2 text-sm text-muted-foreground" role="status">
            {status === 'loading' ? 'Loading judges…' : "Judges can't load right now."}
          </p>
        )}
        {(listReady ? judges : []).map(judge => (
          <button
            key={judge.id}
            type="button"
            aria-pressed={picked === judge.id}
            className={cn(ROW, picked === judge.id && 'bg-primary/10')}
            onClick={() => onPick(judge.id)}
          >
            <span className="flex shrink-0 items-center gap-2 font-semibold">
              {picked === judge.id && <Check className="h-4 w-4" aria-hidden="true" />}
              {judge.name}
            </span>
            <span className="text-right text-sm text-muted-foreground">
              {judge.figures.map(figure => (
                <span
                  key={figure.text}
                  className={cn('block', figure.over && 'font-semibold text-warning')}
                >
                  {figure.text}
                </span>
              ))}
            </span>
          </button>
        ))}
        {listReady && judges.length === 0 && (
          <p className="border-b px-4 py-2 text-sm text-muted-foreground">
            No judges on this show yet.
          </p>
        )}
        {canRemove && (
          <button
            type="button"
            aria-pressed={picked === removeValue}
            className={cn(ROW, picked === removeValue && 'bg-primary/10')}
            onClick={() => onPick(removeValue)}
          >
            <span className="flex items-center gap-2 font-medium">
              {picked === removeValue && <Check className="h-4 w-4" aria-hidden="true" />}
              No judge (remove)
            </span>
          </button>
        )}
      </div>
      {listReady && (
        <button
          type="button"
          className="flex min-h-11 w-full items-center gap-2 px-4 font-semibold text-primary"
          onClick={() => {
            // The list the pick was made in is about to be hidden, so Assign must not keep it.
            onPick(null);
            setAdding(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add another judge
        </button>
      )}
    </div>
  );
}
