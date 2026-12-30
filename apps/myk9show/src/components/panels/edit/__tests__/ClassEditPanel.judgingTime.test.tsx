/** MYK9-3769: "Judging time per dog" on the form Edit class really opens with is saved. */
import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ClassEditPanel } from '../ClassEditPanel';
import type { ClassData } from '@/components/classes/types/classTypes';

vi.mock('@/store/showStore', () => ({ useShowStore: () => ({ shows: [] }) }));
vi.mock('@/store/userStore', () => ({ useUserStore: () => ({ people: [] }) }));
vi.mock('@/hooks/useClassRequirements', () => ({
  useClassRequirements: () => ({ autoFill: undefined }),
}));

function renderPanel(judgingSecondsPerDog: number | null) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const view = render(
    <ClassEditPanel
      open
      onClose={vi.fn()}
      classId="cls-1"
      className="Exterior Excellent"
      initialClassData={
        {
          id: 'cls-1',
          element: 'Exterior',
          level: 'Excellent',
          judgeId: 'judge-1',
          judgeName: 'Jane Judge',
          status: 'Upcoming',
          allowsWaitlist: false,
          judgingSecondsPerDog,
        } as unknown as Partial<ClassData>
      }
      onSave={onSave}
    />
  );
  const save = async () => {
    await view.user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    return onSave.mock.calls[0]![0] as Record<string, unknown>;
  };
  return { ...view, save };
}

describe('ClassEditPanel judging time per dog', () => {
  it('saves a typed time in seconds', async () => {
    const view = renderPanel(null);
    await view.user.type(await screen.findByLabelText('Judging time per dog'), '115');
    expect(await view.save()).toEqual(expect.objectContaining({ judgingSecondsPerDog: 75 }));
  });

  it('clears the stored time when the box is emptied', async () => {
    const view = renderPanel(75);
    await view.user.clear(await screen.findByLabelText('Judging time per dog'));
    expect(await view.save()).toEqual(expect.objectContaining({ judgingSecondsPerDog: null }));
  });

  it('leaves it out of a save that did not change it', async () => {
    const view = renderPanel(75);
    await view.user.click(await screen.findByRole('switch', { name: 'Allow waitlist' }));
    expect(await view.save()).not.toHaveProperty('judgingSecondsPerDog');
  });

  it('describes the field with the note and its own preview, each under its own id', async () => {
    const view = renderPanel(null);
    const input = await screen.findByLabelText('Judging time per dog');
    await view.user.type(input, '115');
    const described = input.getAttribute('aria-describedby')!.split(' ');
    expect(new Set(described).size).toBe(2);
    expect(described.map(id => document.querySelectorAll(`[id="${id}"]`).length)).toEqual([1, 1]);
  });
});
