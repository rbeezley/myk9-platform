/**
 * "What to work on" (MYK9-3914): plain rules over the dog's released results, its upcoming
 * entries, title progress and the journal. No rule speaks without enough data to back it.
 */
import { pluralize } from '@/utils/pluralize';

export interface SuggestionRun {
  element: string;
  /** Trial day, YYYY-MM-DD. */
  date: string;
  qualified: boolean;
}

export interface SuggestionInput {
  /** The sport's elements; anything else is ignored. */
  elements: readonly string[];
  runs: SuggestionRun[];
  upcoming: Array<{ className: string; date: string }>;
  /** One more qualifying run earns the title. */
  nearTitles: Array<{ element: string; abbreviation: string }>;
  sessions: Array<{ date: Date; skills: string[] }>;
  today: Date;
}

export interface TrainingSuggestion {
  element: string;
  text: string;
}

const RECENT_RUNS = 4;
const MIN_RUNS = 3;
const STALE_DAYS = 14;
const MAX_SUGGESTIONS = 3;
const DAY_MS = 86_400_000;

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export function buildTrainingSuggestions(input: SuggestionInput): TrainingSuggestion[] {
  const { elements, runs, upcoming, nearTitles, sessions, today } = input;
  const found = new Map<string, string>();
  const add = (element: string, text: string) => {
    if (!found.has(element)) found.set(element, text);
  };

  // An empty or untagged journal says nothing about what was practiced.
  const journalNamesElements = sessions.some(s => s.skills.some(k => elements.includes(k)));
  if (journalNamesElements) {
    const soonest = [...upcoming].sort((a, b) => a.date.localeCompare(b.date));
    for (const entry of soonest) {
      // Class names are "<element> <level>[ <section>]".
      const element = elements.find(e => entry.className.startsWith(e));
      if (!element) continue;
      const times = sessions.filter(s => s.skills.includes(element)).map(s => s.date.getTime());
      if (times.length === 0) {
        add(
          element,
          `Entered ${shortDate(entry.date)}. No ${element} session in your journal yet.`
        );
        continue;
      }
      const last = startOfDay(new Date(Math.max(...times)));
      const days = Math.round((startOfDay(today).getTime() - last.getTime()) / DAY_MS);
      if (days > STALE_DAYS) {
        add(element, `Entered ${shortDate(entry.date)}. Last practiced ${days} days ago.`);
      }
    }
  }

  for (const element of elements) {
    const recent = runs
      .filter(run => run.element === element)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, RECENT_RUNS);
    const qualified = recent.filter(run => run.qualified).length;
    if (recent.length >= MIN_RUNS && qualified * 2 <= recent.length) {
      add(
        element,
        `Qualified ${qualified} of the last ${recent.length} ${pluralize(recent.length, 'run')}.`
      );
    }
  }

  for (const title of nearTitles) {
    if (elements.includes(title.element)) {
      add(title.element, `One more qualifying run earns ${title.abbreviation}.`);
    }
  }

  return [...found].slice(0, MAX_SUGGESTIONS).map(([element, text]) => ({ element, text }));
}
