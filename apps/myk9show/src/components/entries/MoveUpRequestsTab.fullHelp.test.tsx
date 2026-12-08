/**
 * MYK9-2882: the "class is full" refusal when a secretary accepts a legacy
 * move-up request links to the waitlist section of the secretary guide.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { helpSectionUrl } from '@/lib/help';
import { MOVE_UP_FULL_HELP } from '@/utils/errorHelp';
import { MoveUpRequestsTab } from './MoveUpRequestsTab';

const REQUESTS = vi.hoisted(() => [
  {
    id: 'req-1',
    class_id: 'class-1',
    trial_id: 'trial-1',
    entry_status: 'move-up-requested',
    jump_height: null,
    special_requests: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    handler: 'Alice',
    armband: '1',
    dog: { id: 'dog-1', name: 'Fido', call_name: 'Fido' },
    class: { id: 'class-1', name: 'Novice A', class_number: '1', trial_id: 'trial-1' },
  },
  {
    id: 'req-2',
    class_id: 'class-2',
    trial_id: 'trial-1',
    entry_status: 'move-up-requested',
    jump_height: null,
    special_requests: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    handler: 'Bob',
    armband: '2',
    dog: { id: 'dog-2', name: 'Rex', call_name: 'Rex' },
    class: { id: 'class-2', name: 'Open B', class_number: '2', trial_id: 'trial-1' },
  },
]);

const mocks = vi.hoisted(() => ({
  approve: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { error: mocks.toastError, success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/services/database/day-of-operations', () => ({
  getPendingMoveUpRequests: vi.fn().mockResolvedValue({ data: REQUESTS, error: null }),
  getClassesWithCapacity: vi.fn().mockResolvedValue({ data: [], error: null }),
}));
vi.mock('@/services/show-day/requestManagement', () => ({
  acceptClassChangeRequestReplicated: vi.fn(),
  approveMoveUpRequestReplicated: mocks.approve,
  denyMoveUpRequestReplicated: vi.fn(),
}));
vi.mock('@/services/database/entries/classChangeRequests', async importActual => ({
  ...(await importActual<typeof import('@/services/database/entries/classChangeRequests')>()),
  getClassChangeRequestDetails: vi.fn().mockResolvedValue({
    'req-1': { entryId: 'req-1', targetClassId: null, reason: null, requestedAt: null },
    'req-2': { entryId: 'req-2', targetClassId: null, reason: null, requestedAt: null },
  }),
  getRequestedClassesByIds: vi.fn().mockResolvedValue({}),
}));
vi.mock('@/services/database/trials', () => ({
  getTrialsByShow: vi.fn().mockResolvedValue({ data: [], error: null }),
}));
vi.mock('./MoveUpApproveDialog', () => ({
  MoveUpApproveDialog: ({ onApprove }: { onApprove: (id: string) => void }) => (
    <button type="button" onClick={() => onApprove('class-full')}>
      Approve into full class
    </button>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('MoveUpRequestsTab full-class refusal', () => {
  it('offers the waitlist answer when the target class is full', async () => {
    mocks.approve.mockResolvedValue({ error: { message: 'Class is full' } });
    const user = userEvent.setup();
    render(<MoveUpRequestsTab showId="show-1" />);
    await screen.findAllByTestId('class-change-line');
    await user.click(screen.getAllByRole('button', { name: 'Accept' })[0] as HTMLElement);
    await user.click(await screen.findByRole('button', { name: 'Approve into full class' }));

    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
    const [, options] = mocks.toastError.mock.calls[0] as [
      string,
      { action: { label: string; onClick: () => void } },
    ];
    expect(options.action.label).toBe('What does this mean?');
    options.action.onClick();
    expect(open).toHaveBeenCalledWith(
      helpSectionUrl(MOVE_UP_FULL_HELP),
      '_blank',
      'noopener,noreferrer'
    );
    open.mockRestore();
  });

  it('shows no link for another approve failure', async () => {
    mocks.approve.mockResolvedValue({ error: { message: 'boom' } });
    const user = userEvent.setup();
    render(<MoveUpRequestsTab showId="show-1" />);
    await screen.findAllByTestId('class-change-line');
    await user.click(screen.getAllByRole('button', { name: 'Accept' })[0] as HTMLElement);
    await user.click(await screen.findByRole('button', { name: 'Approve into full class' }));

    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
    expect(mocks.toastError.mock.calls[0]).toHaveLength(1);
  });
});
