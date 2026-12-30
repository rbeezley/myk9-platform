import { getEstimatedJudgingTime } from '@/data/templates/akcScentWorkRules';

const AKC_LEVELS: ReadonlySet<string> = new Set(['Novice', 'Advanced', 'Excellent', 'Master']);
// Rally and others share the level names, so the element must be a Scent Work one.
const AKC_SCENT_ELEMENTS: ReadonlySet<string> = new Set([
  'Container',
  'Interior',
  'Exterior',
  'Buried',
  'Handler Discrimination',
]);

/**
 * Seconds of judging one dog takes in a class (MYK9-3769), or `undefined` when there is no
 * figure to print. The class's own time (`classes.judging_seconds_per_dog`)
 * wins. Without one, only an AKC Scent Work class has a figure: AKC's minutes by level. UKC and
 * ASCA stay blank until a time is typed (owner, 2026-12-29).
 */
export function judgingSecondsPerDog(input: {
  classSeconds: number | null | undefined;
  registryId: string;
  element: string;
  level: string;
}): number | undefined {
  if (input.classSeconds) return input.classSeconds;
  if (input.registryId !== 'AKC') return undefined;
  const { element, level } = input;
  const isScentWork =
    element === 'Detective' || (AKC_SCENT_ELEMENTS.has(element) && AKC_LEVELS.has(level));
  return isScentWork ? getEstimatedJudgingTime(element, level) * 60 : undefined;
}

/** `m:ss`, or `h:mm:ss` from an hour up. */
export function formatJudgingTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * The total for several classes. `undefined` when a class with dogs has no figure, or none does:
 * a total that silently left classes out would read as the whole day.
 */
export function totalJudgingSeconds(
  rows: readonly { count: number; secondsPerDog: number | undefined }[]
): number | undefined {
  if (!rows.some(row => row.secondsPerDog !== undefined)) return undefined;
  if (rows.some(row => row.count > 0 && row.secondsPerDog === undefined)) return undefined;
  return rows.reduce((sum, row) => sum + row.count * (row.secondsPerDog ?? 0), 0);
}
