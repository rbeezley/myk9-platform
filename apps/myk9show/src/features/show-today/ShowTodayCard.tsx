import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePreFavoriteAccountTodayEntries } from './accountTodayEntries';
import { useOpenShowDay } from './useOpenShowDay';
import { formatClassTime } from './showTodayBanner.helpers';
import { pluralize } from '@/utils/pluralize';

// MYK9-2988: My Shows' own show-day card. The Home banner (ShowTodayBanner) is untouched; this
// one answers "which dog, which class, what time" on the first phone screen. Same tinted
// container and tokens as the banner so the two read as one surface.

export interface ShowTodayDogLine {
  key: string;
  dogName: string;
  /** The dog's next class today; null once every class it has today is done. */
  nextClassName: string | null;
  /** Null when the class has no posted time. */
  nextClassTime: string | null;
  allDone: boolean;
}

export interface ShowTodayCardItem {
  showId: string;
  showName: string;
  dogs: ShowTodayDogLine[];
}

/** Dogs listed before "+N more dogs": few enough that the button stays on the first phone screen. */
export const SHOW_TODAY_VISIBLE_DOGS = 3;

function DogLine({ line }: { line: ShowTodayDogLine }) {
  return (
    <li className="flex min-h-11 items-center justify-between gap-3 border-t border-success/40 py-1.5 first:border-t-0">
      <div className="min-w-0">
        <p className="break-words font-semibold text-foreground">{line.dogName}</p>
        <p className="break-words text-sm text-foreground">
          {line.allDone ? 'All classes done today' : (line.nextClassName ?? 'Class pending')}
        </p>
      </div>
      {!line.allDone && (
        <p
          className={`shrink-0 text-right ${line.nextClassTime ? 'font-bold text-foreground' : 'text-sm text-foreground'}`}
        >
          {line.nextClassTime ? (
            <>
              <span className="sr-only">Class starts </span>
              {formatClassTime(line.nextClassTime)}
            </>
          ) : (
            'Time not posted'
          )}
        </p>
      )}
    </li>
  );
}

function ShowBlock({
  item,
  onOpen,
}: {
  item: ShowTodayCardItem;
  onOpen: (showId: string) => Promise<void>;
}) {
  const visible = item.dogs.slice(0, SHOW_TODAY_VISIBLE_DOGS);
  const hidden = item.dogs.length - visible.length;
  return (
    <section
      aria-label={`Show today: ${item.showName}`}
      className="rounded-lg border border-success/40 bg-success/10 px-4 py-3 sm:max-w-xl"
    >
      <p className="text-xs font-semibold uppercase tracking-wider text-success">
        Next class today
      </p>
      <h2 className="mb-2 break-words text-lg font-semibold leading-tight text-foreground">
        {item.showName}
      </h2>
      <ul className="mb-3">
        {visible.map(line => (
          <DogLine key={line.key} line={line} />
        ))}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => void onOpen(item.showId)}
          className="mb-2 inline-flex min-h-11 items-center rounded font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          +{hidden} more {pluralize(hidden, 'dog', 'dogs')}, see all in show day
        </button>
      )}
      <Button
        type="button"
        onClick={() => void onOpen(item.showId)}
        className="min-h-11 w-full sm:w-auto sm:min-w-60"
      >
        Go to show day
        <ChevronRight size={16} />
      </Button>
    </section>
  );
}

/**
 * `items` come from the page's own show groups (dog names and classes are already there), so the
 * card never depends on the offline replica being warm for these entries.
 */
export function ShowTodayCard({ items }: { items: readonly ShowTodayCardItem[] }) {
  const preFavoriteShow = usePreFavoriteAccountTodayEntries();
  const openShow = useOpenShowDay(preFavoriteShow);
  if (items.length === 0) return null;
  return (
    <div className="space-y-3">
      {items.map(item => (
        <ShowBlock key={item.showId} item={item} onOpen={openShow} />
      ))}
    </div>
  );
}
