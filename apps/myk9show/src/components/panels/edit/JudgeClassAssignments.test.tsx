import { describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { AssignJudgesToClasses, JudgeClassCount } from './JudgeClassAssignments';

const counts = new Map([
  ['judge-1', 8],
  ['judge-2', 1],
]);

describe('JudgeClassCount (MYK9-3661)', () => {
  it.each([
    ['judge-1', '8 classes'],
    ['judge-2', '1 class'],
    ['judge-3', 'No classes assigned'],
  ])('says how many classes %s has', (judgeId, text) => {
    render(<JudgeClassCount judgeId={judgeId} counts={counts} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('says nothing while the classes are not known', () => {
    render(<JudgeClassCount judgeId="judge-1" counts={null} />);
    expect(screen.queryByText(/class/i)).not.toBeInTheDocument();
  });
});

describe('AssignJudgesToClasses (MYK9-3661)', () => {
  it('opens the class assignment flow', async () => {
    const onAssign = vi.fn();
    render(<AssignJudgesToClasses onAssign={onAssign} />);
    await userEvent.click(screen.getByRole('button', { name: 'Assign judges to classes' }));
    expect(onAssign).toHaveBeenCalledTimes(1);
  });
});
