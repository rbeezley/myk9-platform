import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { TrainingGoalsDialog } from './TrainingGoalsDialog';

describe('TrainingGoalsDialog', () => {
  it('labels every input of the new-goal row and creates a goal from them', () => {
    const onCreateGoal = vi.fn();
    render(
      <TrainingGoalsDialog
        open
        onOpenChange={vi.fn()}
        goals={[]}
        onCreateGoal={onCreateGoal}
        onToggleGoal={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText('Goal'), { target: { value: 'Earn NW1' } });
    fireEvent.change(screen.getByLabelText('Target date'), { target: { value: '2027-09-01' } });
    fireEvent.change(screen.getByLabelText('Sport'), { target: { value: 'Scent Work' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(onCreateGoal).toHaveBeenCalledWith({
      title: 'Earn NW1',
      target_date: '2027-09-01',
      sport_tag: 'Scent Work',
    });
  });
});
