/**
 * Class judges in the wizard belong to one trial (MYK9-3506). A selected class carries its judge
 * in `classes[].judgeId`, which is what Review and the save read. `judgePicks` only remembers,
 * by class name, what was picked for a class that is not selected right now; `''` there means
 * "No Judge" was chosen, so the one-judge auto-fill leaves the class alone.
 */
export interface TrialJudgeFields {
  judgePicks?: Record<string, string> | undefined;
  classes: Array<{ judgeId?: string | undefined; customizations: Record<string, unknown> }>;
}

const nameOf = (item: TrialJudgeFields['classes'][number]) =>
  String(item.customizations.className ?? '');

/** Class name -> judge id for one trial (`''` or absent: no judge). */
export function trialJudgeMap(trial: TrialJudgeFields): Record<string, string> {
  const map = { ...trial.judgePicks };
  for (const item of trial.classes) {
    const name = nameOf(item);
    if (item.judgeId) map[name] = item.judgeId;
    else if (map[name]) delete map[name];
  }
  return map;
}

/**
 * Applies the secretary's choices (class name -> judge id, `''` for No Judge) to one trial.
 * `isLocked` names classes already saved on the show, whose judge this step must not change.
 */
export function withJudgeChoices<T extends TrialJudgeFields>(
  trial: T,
  choices: Record<string, string>,
  isLocked: (item: T['classes'][number]) => boolean = () => false
): Pick<T, 'classes' | 'judgePicks'> {
  return {
    judgePicks: { ...trialJudgeMap(trial), ...choices },
    classes: trial.classes.map(item => {
      const judgeId = choices[nameOf(item)];
      return judgeId === undefined || isLocked(item)
        ? item
        : { ...item, judgeId: judgeId || undefined };
    }),
  };
}

/** Gives the show's only judge to every class that has none and was not set to No Judge. */
export function withOnlyJudge<T extends TrialJudgeFields>(
  trial: T,
  judgeId: string
): T['classes'] | null {
  const needsJudge = (item: T['classes'][number]) =>
    !item.judgeId && trial.judgePicks?.[nameOf(item)] !== '';
  if (!trial.classes.some(needsJudge)) return null;
  return trial.classes.map(item => (needsJudge(item) ? { ...item, judgeId } : item));
}

/** Takes a judge who left the show off every class and pick of one trial. */
export function withoutJudge<T extends TrialJudgeFields>(trial: T, judgeId: string): T {
  return {
    ...trial,
    judgePicks: Object.fromEntries(
      Object.entries(trial.judgePicks ?? {}).filter(([, picked]) => picked !== judgeId)
    ),
    classes: trial.classes.map(item =>
      item.judgeId === judgeId ? { ...item, judgeId: undefined } : item
    ),
  };
}
