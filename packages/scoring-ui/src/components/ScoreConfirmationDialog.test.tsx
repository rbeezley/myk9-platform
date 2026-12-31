import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { AKCScentWorkLiveScoresheet } from './scoresheets/AKC/AKCScentWorkLiveScoresheet';
import { UKCObedienceLiveScoresheet } from './scoresheets/UKC/UKCObedienceLiveScoresheet';
import type { LiveScoresheetProps } from '../types';

// MYK9-3598: the read-back is modal. Focus goes into it and stays there, the
// sheet behind cannot be reached, and leaving it never submits or clears a score.

const props: LiveScoresheetProps = {
  entry: {
    id: '1',
    armband: 7,
    dogName: 'Rex',
    handlerName: 'Jane Smith',
    className: 'Class',
    element: 'Interior',
    level: 'Advanced',
  },
  classInfo: { element: 'Interior', level: 'Advanced' },
  rules: {
    areaCount: 1,
    timerMode: 'single',
    maxTimeSeconds: 180,
    hideCount: 1,
    hidesKnown: true,
    distractionCount: 0,
  },
  onSubmit: vi.fn(),
  onBack: vi.fn(),
};

async function openFromSave(result: 'Q' | 'NQ') {
  const user = userEvent.setup();
  const onSubmit = vi.fn();
  render(<AKCScentWorkLiveScoresheet {...props} onSubmit={onSubmit} />);
  if (result === 'Q') fireEvent.click(screen.getByRole('button', { name: /use max time/i }));
  fireEvent.click(screen.getByTestId(`result-${result}`));
  if (result === 'NQ') fireEvent.click(screen.getByRole('button', { name: 'Incorrect Call' }));
  const save = screen.getByTestId('submit-btn');
  save.focus();
  await user.keyboard('{Enter}');
  const dialog = await screen.findByRole('dialog', { name: 'Score Confirmation' });
  await waitFor(() => expect(dialog).toHaveFocus());
  return { user, save, dialog, onSubmit };
}

describe.each(['Q', 'NQ'] as const)('Score Confirmation keyboard focus (%s)', result => {
  it('keeps Tab and Shift+Tab inside the read-back', async () => {
    const { user, dialog } = await openFromSave(result);
    for (const step of [false, false, false, false, true, true, true, true]) {
      await user.tab({ shift: step });
      await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    }
  });

  it('makes the sheet behind inert until the read-back closes', async () => {
    const { user, save, dialog } = await openFromSave(result);
    expect(save.closest('[inert]')).not.toBeNull();
    expect(dialog.closest('[aria-hidden="true"], [inert]')).toBeNull();
    expect(dialog).toHaveAccessibleDescription(/Rex.*Result/);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(save.closest('[inert]')).toBeNull();
    await waitFor(() => expect(save).toHaveFocus());
  });

  it.each(['Cancel button', 'Escape'])(
    'returns focus to Save after %s, keeping the score and submitting nothing',
    async way => {
      const { user, save, onSubmit, dialog } = await openFromSave(result);
      const readBack = dialog.textContent;
      if (way === 'Escape') await user.keyboard('{Escape}');
      else await user.click(screen.getAllByRole('button', { name: 'Cancel' }).at(-1)!);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await waitFor(() => expect(save).toHaveFocus());
      expect(onSubmit).not.toHaveBeenCalled();
      await user.keyboard('{Enter}');
      expect((await screen.findByRole('dialog')).textContent).toBe(readBack);
    }
  );

  it('stays open when the backdrop is pressed', async () => {
    const { user, onSubmit } = await openFromSave(result);
    // The viewport covers the backdrop, so this is what a real press lands on.
    await user.click(screen.getByTestId('confirmation-dialog'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('Score Confirmation while the score is being sent', () => {
  it.each([
    ['AKC Scent Work', AKCScentWorkLiveScoresheet],
    ['UKC Obedience', UKCObedienceLiveScoresheet],
  ])('%s submits once and ignores Escape', async (_name, Sheet) => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(() => new Promise<void>(() => {}));
    render(<Sheet {...props} onSubmit={onSubmit} />);
    const points = screen.queryByTestId('points-input');
    if (points) fireEvent.change(points, { target: { value: '150' } });
    else fireEvent.click(screen.getByRole('button', { name: /use max time/i }));
    if (!points) fireEvent.click(screen.getByTestId('result-Q'));
    await user.click(screen.getByTestId('submit-btn'));
    const confirm = await screen.findByTestId('confirm-submit-btn');
    await user.click(confirm);
    await user.click(confirm);
    await user.keyboard('{Escape}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(confirm).toBeDisabled();
    expect(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' })
    ).toBeDisabled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
