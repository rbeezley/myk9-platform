/**
 * Arranges one sport's title progress for the trail view (MYK9-3363). It only groups and words
 * what the title engine computed: no counting happens here.
 */
import type { TitleProgressResult } from '@/services/titleEngine';
import { formatDateMMDDYYYY } from '@/utils/dateFormat';
import { pluralize } from '@/utils/pluralize';
import type { SportTitleRow } from '@/types/sport-template-types';

export interface TitleTrack {
  element: string;
  /** The element's titles, lowest first. */
  steps: TitleProgressResult[];
}

export interface SportTrailGroups {
  /** One trail per element the dog has something recorded on. */
  tracks: TitleTrack[];
  /** Elite, level and champion titles with something recorded toward them. */
  others: TitleProgressResult[];
}

export const hasSomething = (title: TitleProgressResult) => title.isEarned || title.earnedLegs > 0;

export function buildSportTrails(
  progress: TitleProgressResult[],
  titles: SportTitleRow[]
): SportTrailGroups {
  const elementOf = new Map(
    titles
      .filter(t => t.title_type === 'element' && t.required_elements.length === 1)
      .map(t => [t.id, t.required_elements[0]!])
  );

  const byElement = new Map<string, TitleProgressResult[]>();
  const others: TitleProgressResult[] = [];
  for (const title of [...progress].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const element = elementOf.get(title.titleId);
    if (element === undefined) {
      if (hasSomething(title)) others.push(title);
      continue;
    }
    byElement.set(element, [...(byElement.get(element) ?? []), title]);
  }

  const tracks = [...byElement]
    .filter(([, steps]) => steps.some(hasSomething))
    .map(([element, steps]) => ({ element, steps }));

  return { tracks, others };
}

/**
 * The step the dog is working on: the first unearned one it may work toward that has a run, else
 * the first it may work toward. UKC and ASCA element titles have no prerequisite, so a dog can
 * have runs at a level above an empty one.
 */
export function currentStep(steps: TitleProgressResult[]): TitleProgressResult | undefined {
  const open = steps.filter(step => !step.isEarned && step.prerequisiteMet);
  return open.find(step => step.earnedLegs > 0) ?? open[0];
}

export function remainingLine(title: TitleProgressResult): string {
  const remaining = title.requiredLegs - title.earnedLegs;
  return `${remaining} more qualifying ${pluralize(remaining, 'run')} to earn ${title.abbreviation}`;
}

/** A multi-element title, said as the element titles it needs and which of them are counted. */
export function elementTitlesLine(title: TitleProgressResult): string {
  const missing = title.requiredElementTitles.filter(a => !title.earnedElementTitles.includes(a));
  const count = `${title.earnedElementTitles.length} of ${title.requiredElementTitles.length} element titles`;
  return missing.length ? `${count}. Still needs ${missing.join(', ')}` : count;
}

export function stepState(step: TitleProgressResult, current: TitleProgressResult | undefined) {
  if (step.isEarned) return 'Counted';
  if (step.earnedLegs > 0 && step.prerequisiteMet) return 'In progress';
  return step === current ? 'Next' : 'Later';
}

export function otherTitleLine(title: TitleProgressResult): string {
  if (title.isEarned) {
    return title.earnedDate ? `Counted ${formatDateMMDDYYYY(title.earnedDate)}` : 'Counted';
  }
  let need = title.requiredElementTitles.length ? elementTitlesLine(title) : remainingLine(title);
  // A champion title needs its share of runs in each element (MYK9-3388): say where each stands.
  if (title.elementProgress) {
    const each = title.elementProgress.map(e => `${e.element} ${e.earned}/${e.required}`);
    need = `${need} (${each.join(', ')})`;
  }
  return title.prerequisiteMet ? need : `${need}, after the title before it`;
}
