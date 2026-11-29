import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent, waitFor, within } from '@/test/utils/testUtils';
import type { ResultSubmissionRow } from '@/hooks/mutations/useResultSubmission';
import { SubmissionHistory } from './SubmissionHistory';

const mocks = vi.hoisted(() => ({
  withdraw: vi.fn(),
  isPending: false,
  personId: 'person-1' as string | null,
  canOperate: true,
}));

vi.mock('@/hooks/mutations/useResultSubmission', () => ({
  useWithdrawResultSubmission: () => ({
    mutateAsync: mocks.withdraw,
    isPending: mocks.isPending,
  }),
}));
vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({ status: 'resolved', canOperate: mocks.canOperate }),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ personId: mocks.personId }),
}));

function row(overrides: Partial<ResultSubmissionRow> = {}): ResultSubmissionRow {
  return {
    id: 'sub-1',
    show_id: 'show-1',
    trial_id: null,
    organization: 'AKC',
    sport_type: 'scent_work',
    submitted_at: '2026-11-14T18:00:00Z',
    submitted_by: null,
    xml_payload: null,
    status: 'submitted',
    withdrawn_at: null,
    withdrawn_by: null,
    withdrawn_reason: null,
    ...overrides,
  };
}

function renderHistory(history: ResultSubmissionRow[], onUndone?: () => void) {
  return render(<SubmissionHistory history={history} isLoading={false} onUndone={onUndone} />);
}

describe('Undo a "Mark as submitted" record (MYK9-2432)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isPending = false;
    mocks.personId = 'person-1';
    mocks.canOperate = true;
    mocks.withdraw.mockResolvedValue(undefined);
  });

  it('offers Undo only on a record marked by hand that still stands', () => {
    renderHistory([
      row({ id: 'marked' }),
      row({ id: 'emailed', status: 'sent' }),
      row({
        id: 'undone',
        withdrawn_at: '2026-11-14T19:00:00Z',
        withdrawn_by: 'person-1',
        withdrawn_reason: 'Wrong show',
      }),
    ]);

    expect(screen.getAllByTestId('undo-submission-btn')).toHaveLength(1);
  });

  it('hides Undo from a viewer who cannot operate the show, and keeps the history readable', () => {
    mocks.canOperate = false;
    renderHistory([row()]);

    expect(screen.queryByTestId('undo-submission-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('history-table')).toHaveTextContent('Marked submitted');
  });

  it('says only this record stops counting, and promises nothing else', async () => {
    const user = userEvent.setup();
    renderHistory([row()]);

    await user.click(screen.getByTestId('undo-submission-btn'));
    const dialog = await screen.findByTestId('undo-submission-dialog');
    expect(dialog).toHaveTextContent(/Only this AKC record from .+ stops counting as submitted\./);
    expect(dialog).toHaveTextContent('Any other sends or records for this show stay as they are.');
    expect(dialog).not.toHaveTextContent(/still to send/i);
  });

  it('will not undo without a reason, then sends the trimmed reason', async () => {
    const user = userEvent.setup();
    const onUndone = vi.fn();
    renderHistory([row()], onUndone);

    await user.click(screen.getByTestId('undo-submission-btn'));
    const dialog = await screen.findByTestId('undo-submission-dialog');
    const confirm = within(dialog).getByTestId('undo-submission-confirm');
    expect(confirm).toBeDisabled();

    await user.type(within(dialog).getByTestId('undo-submission-reason'), '   ');
    expect(confirm).toBeDisabled();

    await user.type(within(dialog).getByTestId('undo-submission-reason'), 'Tapped the wrong show');
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    expect(mocks.withdraw).toHaveBeenCalledWith({
      submissionId: 'sub-1',
      reason: 'Tapped the wrong show',
    });
    await waitFor(() =>
      expect(screen.queryByTestId('undo-submission-dialog')).not.toBeInTheDocument()
    );
    expect(onUndone).toHaveBeenCalledTimes(1);
  });

  it('keeps the dialog and the reason open when the undo is refused', async () => {
    mocks.withdraw.mockRejectedValue(new Error('This submission record was already undone.'));
    const user = userEvent.setup();
    renderHistory([row()]);

    await user.click(screen.getByTestId('undo-submission-btn'));
    const dialog = await screen.findByTestId('undo-submission-dialog');
    await user.type(within(dialog).getByTestId('undo-submission-reason'), 'Wrong show');
    await user.click(within(dialog).getByTestId('undo-submission-confirm'));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The record could not be undone. This submission record was already undone.'
    );
    expect(within(dialog).getByTestId('undo-submission-reason')).toHaveValue('Wrong show');
  });

  it('keeps an undone record on view with when, who and why', () => {
    renderHistory([
      row({
        withdrawn_at: '2026-11-14T19:00:00Z',
        withdrawn_by: 'person-1',
        withdrawn_reason: 'Tapped the wrong show',
      }),
    ]);

    const note = screen.getByTestId('withdrawn-note');
    expect(note).toHaveTextContent('Undone');
    expect(note).toHaveTextContent(/Undone by you on .+\. Reason: Tapped the wrong show/);
    expect(screen.queryByText('Marked submitted')).not.toBeInTheDocument();
  });

  it('does not say "by you" for a record another account undid', () => {
    mocks.personId = 'person-2';
    renderHistory([
      row({
        withdrawn_at: '2026-11-14T19:00:00Z',
        withdrawn_by: 'person-1',
        withdrawn_reason: 'Wrong show',
      }),
    ]);

    expect(screen.getByTestId('withdrawn-note')).not.toHaveTextContent('by you');
  });
});
