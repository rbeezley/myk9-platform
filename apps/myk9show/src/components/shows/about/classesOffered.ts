import { formatTrialLabel, normalizeClassStatus, CLASS_STATUS } from '@myk9/core';
import type { ClassInfo } from '@/components/shows/tabs/classInfo';
import type { Trial } from '@/components/trials/types/trial.types';
import { hasDisplayableJudgeName } from '@/components/shows/overview/overviewJudges';
import { elementRank, levelRank } from '@/components/entries/management/scentWorkMergedOrder';
import {
  formatTrialDay,
  labelTrialClasses,
  splitPlainFromSectioned,
} from '@/features/_shared/landing/offeredClasses';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';

export interface OfferedLevelNames {
  level: string;
  sections: string[];
}

/** The levels of one element that one judge has; `judge` is null when nobody is assigned. */
export interface JudgeLevels {
  judge: string | null;
  levels: OfferedLevelNames[];
}

export interface OfferedTrial {
  trialId: string;
  trialName: string;
  day: string | null;
  elements: Array<{ element: string; groups: JudgeLevels[] }>;
  /** Every judge in the trial, in the order they appear; null stands for "not assigned". */
  judges: Array<string | null>;
}

const UNRANKED = Number.MAX_SAFE_INTEGER;

/** Registry order (Container, Interior...; Novice, Advanced...), unknown words last. */
function inRegistryOrder(a: ClassInfo, b: ClassInfo): number {
  return (
    (elementRank(a.element) ?? UNRANKED) - (elementRank(b.element) ?? UNRANKED) ||
    (levelRank(a.level) ?? UNRANKED) - (levelRank(b.level) ?? UNRANKED) ||
    a.section.localeCompare(b.section)
  );
}

function judgeOf(cls: ClassInfo): string | null {
  const name = cls.judgeName;
  return !isUnsetJudgeName(name) && hasDisplayableJudgeName(name) ? name.trim() : null;
}

function offeredTrial(trial: Trial, classes: ClassInfo[]): OfferedTrial {
  const labelled = labelTrialClasses(
    [...classes].sort(inRegistryOrder).map(cls => ({ ...cls, name: cls.className ?? cls.name }))
  );
  // Two judges may share a name, so a judge is told apart by id where there is one.
  const names = new Map<string, string | null>();
  const elements = new Map<string, Map<string, Map<string, Set<string>>>>();

  for (const { element, level, section, source } of labelled) {
    const name = judgeOf(source);
    const judge = name === null ? '' : source.judgeId || name;
    names.set(judge, name);

    const groups = elements.get(element) ?? new Map<string, Map<string, Set<string>>>();
    elements.set(element, groups);
    const levels = groups.get(judge) ?? new Map<string, Set<string>>();
    groups.set(judge, levels);
    const sections = levels.get(level) ?? new Set<string>();
    levels.set(level, sections);
    sections.add(section);
  }

  return {
    trialId: trial.id,
    trialName: formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber }),
    day: formatTrialDay(trial.trialDate),
    elements: [...elements].map(([element, groups]) => ({
      element,
      groups: [...groups].map(([judge, levels]) => ({
        judge: names.get(judge) ?? null,
        levels: [...levels].flatMap(([level, sections]) =>
          splitPlainFromSectioned([...sections], section => section).map(part => ({
            level,
            sections: part.filter(Boolean),
          }))
        ),
      })),
    })),
    judges: [...names.values()],
  };
}

/** The classes each trial offers, by element, with who judges them. Cancelled classes are not offered. */
export function buildClassesOffered(
  trials: readonly Trial[],
  classes: readonly ClassInfo[]
): OfferedTrial[] {
  return trials.map(trial =>
    offeredTrial(
      trial,
      classes.filter(
        cls =>
          cls.trialId === trial.id && normalizeClassStatus(cls.status) !== CLASS_STATUS.CANCELLED
      )
    )
  );
}
