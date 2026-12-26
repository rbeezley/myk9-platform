import type { PremiumTrialFacts } from '../../premiumFacts';

type JudgeFact = PremiumTrialFacts['judges'][number];

/**
 * "Jane Smith, Springfield, IL", or the name alone for a judge with no city (MYK9-2067), then
 * " (ASCA-approved judge, Region 4)" when the premium carries an affiliation (MYK9-2292; the facts
 * hold one only on an ASCA premium).
 */
export function judgeHeading(judge: JudgeFact): string {
  const named = judge.residence ? `${judge.name}, ${judge.residence}` : judge.name;
  return judge.affiliation ? `${named} (${judge.affiliation})` : named;
}

/** The judge's classes as one line, or null when they have none (a judge on every class). */
function judgeClassesLine(judge: JudgeFact): string | null {
  return judge.classes.length > 0 ? judge.classes.join(', ') : null;
}

/**
 * The judge's classes, or null when the line would repeat another listing: a judge on every class
 * the trial lists (the trial's own class list follows), or a trial that prints a judge grid, which
 * is then its one record of who judges what (MYK9-3485).
 */
export function judgeOwnClassesLine(
  judge: JudgeFact,
  trial: { judgeGrid: unknown; classLabels: readonly string[] }
): string | null {
  if (trial.judgeGrid) return null;
  const covers =
    judge.classes.length === trial.classLabels.length &&
    judge.classes.every(label => trial.classLabels.includes(label));
  return covers ? null : judgeClassesLine(judge);
}

/** The heading with the classes on a second line, for the bodies that give a judge a row. */
export function judgeBlockText(
  judge: JudgeFact,
  trial: { judgeGrid: unknown; classLabels: readonly string[] }
): string {
  const classes = judgeOwnClassesLine(judge, trial);
  return classes ? `${judgeHeading(judge)}\n${classes}` : judgeHeading(judge);
}
