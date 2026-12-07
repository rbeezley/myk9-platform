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
export function judgeClassesLine(judge: JudgeFact): string | null {
  return judge.classes.length > 0 ? judge.classes.join(', ') : null;
}

/**
 * The heading with the classes on a second line, for the bodies that give a judge a row. A judge
 * on every class the trial lists gets the heading alone: the trial's own class list follows it
 * and would print the same line twice.
 */
export function judgeBlockText(judge: JudgeFact, trialClassLabels: readonly string[] = []): string {
  const covers =
    judge.classes.length === trialClassLabels.length &&
    judge.classes.every(label => trialClassLabels.includes(label));
  const classes = covers ? null : judgeClassesLine(judge);
  return classes ? `${judgeHeading(judge)}\n${classes}` : judgeHeading(judge);
}
