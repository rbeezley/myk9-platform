import { useState } from 'react';
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import { replicatedClassesTable } from '@/services/replication';

import { clockOnDateToIso } from '@/components/trials/trialDateTime';

import { ClassActualStartEditor } from './ClassActualStartEditor';

vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { updateClass: vi.fn(async () => 'mutation-1') },
}));

const updateClass = vi.mocked(replicatedClassesTable.updateClass);

describe('clockOnDateToIso', () => {
  it('reads the typed clock in the trial time zone on the trial date', () => {
    // 9:42 AM in Chicago on Oct 10 (CDT, UTC-5) is 14:42Z.
    expect(clockOnDateToIso('2026-10-10', '9:42 AM', 'America/Chicago')).toBe(
      '2026-10-10T14:42:00.000Z'
    );
  });

  it('returns null for a time or date it cannot read', () => {
    expect(clockOnDateToIso('2026-10-10', 'soon', 'America/Chicago')).toBeNull();
    expect(clockOnDateToIso('10/10/2026', '9:42 AM', 'America/Chicago')).toBeNull();
  });
});

describe('ClassActualStartEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function Harness({
    classId = 'class-1',
    className = 'Vehicle Elite B',
    hasStart,
    startOpen = true,
  }: {
    classId?: string;
    className?: string;
    hasStart: boolean;
    startOpen?: boolean;
  }) {
    const [open, setOpen] = useState(startOpen);
    return (
      <ClassActualStartEditor
        classId={classId}
        className={className}
        trialDate="2026-10-10"
        timeZone="America/Chicago"
        hasStart={hasStart}
        open={open}
        onOpenChange={setOpen}
      />
    );
  }

  const field = () => screen.getByLabelText('Start time for Vehicle Elite B');

  it('renders nothing while closed', () => {
    render(<Harness hasStart startOpen={false} />);

    expect(screen.queryByLabelText('Start time for Vehicle Elite B')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('clears a recorded start from the open form and closes it', async () => {
    const { user } = render(<Harness hasStart />);

    await user.click(screen.getByRole('button', { name: 'Clear start time for Vehicle Elite B' }));

    expect(updateClass).toHaveBeenCalledWith('class-1', { actual_start_time: undefined });
    expect(screen.queryByLabelText('Start time for Vehicle Elite B')).not.toBeInTheDocument();
  });

  it('confirms device storage only after the Show Desk write succeeds', async () => {
    let finish!: (id: string) => void;
    updateClass.mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    const { user } = render(<Harness hasStart />);
    await user.type(field(), '9:42 AM');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Saving…')).toBeVisible();
    expect(screen.queryByText('Saved on this device')).toBeNull();
    finish('mutation-1');
    expect(await screen.findByText('Saved on this device')).toBeVisible();
  });

  it('saves an edited start as the trial-local instant', async () => {
    const { user } = render(<Harness hasStart />);

    await user.type(field(), '9:42 AM');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(updateClass).toHaveBeenCalledWith('class-1', {
      actual_start_time: '2026-10-10T14:42:00.000Z',
    });
  });

  it('keeps the time input, Save and Cancel in a wrapping group with Save and Cancel kept together (MYK9-1866)', () => {
    render(<Harness hasStart />);
    const row = screen.getByTestId('class-start-row');
    expect(row.className).toContain('flex-wrap');
    const actions = screen.getByTestId('clock-time-actions');
    expect(actions.className).toContain('shrink-0');
    expect(actions).toContainElement(screen.getByRole('button', { name: 'Save' }));
    expect(actions).toContainElement(screen.getByRole('button', { name: 'Cancel' }));
    expect(row).toContainElement(screen.getByRole('textbox'));
    expect(row).toContainElement(screen.getByRole('button', { name: 'Save' }));
    expect(row).toContainElement(screen.getByRole('button', { name: 'Cancel' }));
    expect(row).not.toContainElement(screen.getByRole('button', { name: /Clear start/ }));
  });

  it('offers no Clear start when no start is recorded', () => {
    render(<Harness hasStart={false} />);

    expect(screen.queryByRole('button', { name: /Clear start/ })).not.toBeInTheDocument();
  });

  it('refuses an unreadable time without writing', async () => {
    const { user } = render(<Harness hasStart={false} />);

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a time like 9:42 AM.');
    expect(updateClass).not.toHaveBeenCalled();
  });

  it('shows a retryable error after a rejected clear, then recovers on retry', async () => {
    updateClass.mockRejectedValueOnce(new Error('synthetic local storage failure'));
    const { user } = render(<Harness hasStart />);
    const clear = () =>
      screen.getByRole('button', { name: 'Clear start time for Vehicle Elite B' });

    await user.click(clear());

    expect(updateClass).toHaveBeenCalledWith('class-1', { actual_start_time: undefined });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not save the start time. Try again.'
    );
    expect(clear()).toBeEnabled();

    await user.click(clear());

    expect(updateClass).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('restores the retry target when an Enter save fails after focus drops', async () => {
    let rejectWrite!: (error: Error) => void;
    updateClass.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectWrite = reject;
      })
    );
    const { user } = render(<Harness hasStart />);
    await user.type(field(), '9:42 AM{Enter}');
    expect(field()).toBeDisabled();
    // jsdom keeps focus when disabling an input. Model the browser's focus loss.
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    outside.remove();
    expect(document.body).toHaveFocus();
    rejectWrite(new Error('device write failed'));
    await screen.findByRole('alert');
    // The alert shows before the effect that moves focus has run, so wait for the focus itself.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Saved on this device')).toBeVisible();
    expect(updateClass).toHaveBeenCalledTimes(2);
  });

  it('keeps the form open with feedback when saving an edit is rejected', async () => {
    updateClass.mockRejectedValueOnce(new Error('synthetic local storage failure'));
    const { user } = render(<Harness hasStart />);

    await user.type(field(), '9:42 AM');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not save the start time. Try again.'
    );
    expect(field()).toBeInTheDocument();
  });

  it('does not carry a clear error or a draft onto a different class', async () => {
    updateClass.mockRejectedValueOnce(new Error('synthetic local storage failure'));
    const { user, rerender } = render(<Harness hasStart />);

    await user.click(screen.getByRole('button', { name: 'Clear start time for Vehicle Elite B' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();

    rerender(<Harness classId="class-2" className="Interior Elite A" hasStart />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Start time for Interior Elite A')).toHaveValue('');
  });
});
