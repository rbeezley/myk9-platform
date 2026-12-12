import { describe, expect, it } from 'vitest';

import type { ClassChecklistItem, ClassChecklistState } from '../classChecklist';
import { summarizeClassChecklist } from '../classChecklist';
import { buildClassSteps } from '../classStepBarModel';
import { buildStepSegmentGroups, stepPhaseLabel } from '../classStepSegmentModel';
import type { SecretaryCockpitPaperwork } from '../secretaryCockpitTypes';

function items(states: ClassChecklistState[]): ClassChecklistItem[] {
  const ids = [
    ['check-in-sheet', 'Check-in sheet'],
    ['scoresheet', 'Score sheets'],
    ['class-started', 'Class started'],
    ['scoring-complete', 'Scoring complete'],
    ['results-sheet', 'Preliminary results'],
    ['result-labels', 'Result labels'],
    ['judge-signature', "Judge's initials"],
  ] as const;
  return ids.map(([id, label], index) => ({ id, label, state: states[index] ?? 'todo' }));
}

const PAPER_STATE = {
  done: 'current',
  todo: 'unconfirmed',
  reprint: 'stale',
  unknown: 'unknown',
} as const;

/** The paperwork rows behind the two sheet items, in the states the items say. */
function paperworkFor(list: readonly ClassChecklistItem[]): SecretaryCockpitPaperwork[] {
  return list
    .filter(item => item.id === 'check-in-sheet' || item.id === 'scoresheet')
    .map(item => ({ reportId: item.id, label: item.label, state: PAPER_STATE[item.state] }));
}

function groupsFor(states: ClassChecklistState[]) {
  const list = items(states);
  return buildStepSegmentGroups(
    buildClassSteps(list, paperworkFor(list)),
    summarizeClassChecklist(list)
  );
}

describe('checklist bar segments (MYK9-2968)', () => {
  it('draws one segment per checklist item, so the bar matches "x of 7"', () => {
    const groups = groupsFor(['done', 'done', 'done', 'todo', 'todo', 'todo', 'todo']);
    expect(groups.flatMap(group => group.states)).toHaveLength(7);
    expect(groups.map(group => group.states.length)).toEqual([2, 1, 1, 1, 1, 1]);
  });

  it('gives the paperwork pair one label over both its segments', () => {
    const [paperwork] = groupsFor(['done', 'todo', 'todo', 'todo', 'todo', 'todo', 'todo']);
    expect(paperwork).toMatchObject({ id: 'print-paperwork', states: ['done', 'todo'] });
  });

  it('words each step by where it stands: done, the current one, and not reached', () => {
    const groups = groupsFor(['done', 'done', 'done', 'todo', 'todo', 'todo', 'todo']);
    expect(groups.map(group => [group.phase, group.label])).toEqual([
      ['done', 'Paperwork printed'],
      ['done', 'Class started'],
      ['current', 'Scoring in progress'],
      ['later', 'Preliminary results'],
      ['later', 'Result labels'],
      ['later', "Judge's initials"],
    ]);
  });

  it('marks only the first step not done as current, as the summary line does', () => {
    const groups = groupsFor(['todo', 'todo', 'todo', 'todo', 'todo', 'todo', 'todo']);
    expect(groups.filter(group => group.phase === 'current').map(group => group.label)).toEqual([
      'Print paperwork',
    ]);
  });

  it('keeps a reprint or unknown item visible in its own segment', () => {
    const groups = groupsFor(['done', 'done', 'done', 'done', 'reprint', 'unknown', 'todo']);
    expect(groups.flatMap(group => group.states)).toEqual([
      'done',
      'done',
      'done',
      'done',
      'reprint',
      'unknown',
      'todo',
    ]);
  });

  it('says print and printed for the sheets after scoring, and recorded for the judge', () => {
    expect(stepPhaseLabel({ id: 'results-sheet', label: 'Results' }, 'current')).toBe(
      'Print results'
    );
    expect(stepPhaseLabel({ id: 'result-labels', label: 'Result labels' }, 'done')).toBe(
      'Result labels printed'
    );
    expect(stepPhaseLabel({ id: 'class-started', label: 'Class started' }, 'current')).toBe(
      'Start the class'
    );
    expect(stepPhaseLabel({ id: 'judge-signature', label: "Judge's initials" }, 'done')).toBe(
      "Judge's initials recorded"
    );
  });
});
