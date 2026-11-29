import { beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor, within } from '@testing-library/react';
import { render, screen } from '@/test/utils/testUtils';
import { NO_FLAGS } from '@/features/show-closeout/flaggedPullsTestUtils';
import { CloseOutShowAction } from '../CloseOutShowAction';
import { buildCloseoutReadiness } from '../showCloseOutShow';

const saveOpenLinesMock = vi.hoisted(() => vi.fn());

vi.mock('@/services/database/showCloseNotes', () => ({
  saveClosedOpenLines: saveOpenLinesMock,
  saveReopenReason: vi.fn(),
}));

vi.mock('../ReopenShowAction', () => ({ ReopenShowAction: () => null }));

vi.mock('@/services/replication', () => ({
  replicatedShowsTable: { updateShow: vi.fn().mockResolvedValue('show-mutation') },
  replicatedTrialsTable: { updateTrial: vi.fn().mockResolvedValue('trial-mutation') },
  replicatedClassesTable: { updateClass: vi.fn().mockResolvedValue('class-mutation') },
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const OWE_TEXT = '3 entry forms still owe money.';
const UNKNOWN_TEXT = 'Payments could not be checked, so whether money is still owed is unknown.';
const PAYMENT_DUE_HREF = '/shows/show-1/entries?mode=review&attention=accepted&payment=pending';

/** Everything else about the show is done: scored, results sent, no incidents, no flags. */
const CLEAN_SHOW = {
  show: { id: 'show-1', status: 'published' },
  trials: [{ id: 'trial-1', status: 'in_progress' }],
  classes: [{ id: 'class-1', status: 'in_progress', entryCount: 1, scoredCount: 1 }],
  entries: [],
  incidents: { reportableCount: 0, urgentCount: 0 },
  submissions: [{ status: 'sent' }],
  flaggedPulls: NO_FLAGS,
};

async function openDialog(user: { click: (element: Element) => Promise<void> }) {
  const action = screen.getByRole('region', { name: 'Close the show' });
  await user.click(within(action).getByRole('button', { name: 'Close the show' }));
  return screen.findByRole('alertdialog');
}

describe('MYK9-2552: closing a show while money is still due', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    saveOpenLinesMock.mockResolvedValue(undefined);
  });

  it('is the only close concern of an otherwise finished show', () => {
    const readiness = buildCloseoutReadiness({
      ...CLEAN_SHOW,
      paymentDue: { status: 'read', formCount: 3 },
    });
    expect(readiness.concernItems).toEqual([{ kind: 'payment-due', text: OWE_TEXT }]);
    expect(readiness.openLines).toEqual([{ key: 'payment-due', count: 3 }]);
  });

  it('raises nothing when no form owes money', () => {
    const readiness = buildCloseoutReadiness({
      ...CLEAN_SHOW,
      paymentDue: { status: 'read', formCount: 0 },
    });
    expect(readiness).toMatchObject({ hasConcerns: false, openLines: [] });
  });

  it('shows the line in the dialog, links to the forms, and records it on Close anyway', async () => {
    const { user } = render(
      <CloseOutShowAction {...CLEAN_SHOW} paymentDue={{ status: 'read', formCount: 3 }} />
    );

    const dialog = await openDialog(user);
    expect(within(dialog).getByText(OWE_TEXT, { exact: false })).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Open payment due' })).toHaveAttribute(
      'href',
      PAYMENT_DUE_HREF
    );

    await user.click(within(dialog).getByRole('button', { name: 'Close anyway' }));
    await waitFor(() =>
      expect(saveOpenLinesMock).toHaveBeenCalledWith('show-1', [{ key: 'payment-due', count: 3 }])
    );
  });

  it('says payments could not be checked, links nowhere, and records an unknown count', async () => {
    const { user } = render(
      <CloseOutShowAction {...CLEAN_SHOW} paymentDue={{ status: 'failed' }} />
    );

    const dialog = await openDialog(user);
    expect(within(dialog).getByText(UNKNOWN_TEXT)).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('link', { name: 'Open payment due' })
    ).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Close anyway' }));
    await waitFor(() =>
      expect(saveOpenLinesMock).toHaveBeenCalledWith('show-1', [
        { key: 'payment-due', count: null },
      ])
    );
  });
});
