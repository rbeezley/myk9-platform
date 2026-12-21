import { describe, expect, it, vi } from 'vitest';

import { render, screen } from '@/test/utils/testUtils';

import { ResultsUnjudgedDayRow } from './ResultsUnjudgedDayRow';
import type { JudgeSignOffGroup, JudgeSignOffGroupClass } from './judgeSignOffGroup';

const doneClass: JudgeSignOffGroupClass = {
  id: 'class-1',
  name: 'Novice A',
  trialLabel: 'Trial 1',
  runFinished: true,
  needsCompletion: false,
  signedOffAt: null,
  recordable: true,
};

function makeGroup(overrides: Partial<JudgeSignOffGroup> = {}): JudgeSignOffGroup {
  return {
    key: 'unjudged-day',
    judgeName: '',
    dayLabel: 'Sat, Oct 10',
    day: '2026-10-10',
    registryId: 'registry-1',
    classes: [doneClass],
    finishedCount: 1,
    signedCount: 0,
    dayComplete: true,
    recordClassIds: ['class-1'],
    catalogScope: { kind: 'show', showId: 'show-1' },
    ...overrides,
  };
}

function renderRow(group: JudgeSignOffGroup) {
  return render(
    <ul>
      <ResultsUnjudgedDayRow
        showId="show-1"
        group={group}
        returnTo="/shows/show-1/results"
        pending={false}
        onRecordInitials={vi.fn()}
        onUndo={vi.fn()}
      />
    </ul>
  );
}

function outlined(): HTMLElement[] {
  return [...screen.getAllByRole('listitem')[0]!.querySelectorAll<HTMLElement>('button, a')].filter(
    el => el.classList.contains('border-border')
  );
}

describe('ResultsUnjudgedDayRow', () => {
  it('shows one outline action when Record initials and Set judge are both offered', () => {
    renderRow(makeGroup());

    const record = screen.getByRole('button', { name: /Record/ });
    const setJudge = screen.getByRole('link', { name: /Set judge/ });

    expect(outlined()).toEqual([record]);
    expect(setJudge).not.toHaveClass('border-border');
    expect(setJudge).toHaveClass('min-h-11');
  });

  it('keeps Set judge as the outline action when Record initials is not showing', () => {
    renderRow(makeGroup({ recordClassIds: [] }));

    expect(screen.queryByRole('button', { name: /Record/ })).not.toBeInTheDocument();
    const setJudge = screen.getByRole('link', { name: /Set judge/ });
    expect(outlined()).toEqual([setJudge]);
    expect(setJudge).toHaveClass('min-h-11');
  });

  it('drops Set judge to ghost when Mark complete first is the outline action', () => {
    renderRow(
      makeGroup({
        recordClassIds: [],
        classes: [{ ...doneClass, needsCompletion: true }],
      })
    );

    const markComplete = screen.getByRole('link', { name: /Mark complete first/ });
    const setJudge = screen.getByRole('link', { name: /Set judge/ });
    expect(outlined()).toEqual([markComplete]);
    expect(setJudge).not.toHaveClass('border-border');
    expect(setJudge).toHaveClass('min-h-11');
  });

  it('keeps Set judge as the outline action after sign-off, with Undo quiet', () => {
    renderRow(
      makeGroup({
        recordClassIds: [],
        classes: [{ ...doneClass, signedOffAt: '2026-10-10T12:00:00Z' }],
      })
    );

    const undo = screen.getByRole('button', { name: /Undo/ });
    const setJudge = screen.getByRole('link', { name: /Set judge/ });
    expect(outlined()).toEqual([setJudge]);
    expect(undo).not.toHaveClass('border-border');
    expect(undo).toHaveClass('min-h-11');
  });
});
