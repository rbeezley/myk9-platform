import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent, waitFor, within } from '@/test/utils/testUtils';
import type { ResultSubmissionRow } from '@/hooks/mutations/useResultSubmission';
import { ScopeType, UserRole, type RoleScope } from '@/types/auth-types';
import { SubmissionHistory } from './SubmissionHistory';

const mocks = vi.hoisted(() => ({
  withdraw: vi.fn(),
  isPending: false,
  personId: 'person-1' as string | null,
  roles: [] as string[],
  scopes: [] as RoleScope[],
}));

/** The show's club. */
const CLUB_B = 'club-b';
const CLUB_A = 'club-a';

function clubScope(roleId: string, clubId: string): RoleScope {
  return {
    userId: 'user-1',
    roleId,
    scopeType: ScopeType.CLUB,
    scopeId: clubId,
    clubId,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  };
}

vi.mock('@/hooks/mutations/useResultSubmission', () => ({
  useWithdrawResultSubmission: () => ({
    mutateAsync: mocks.withdraw,
    isPending: mocks.isPending,
  }),
}));
// The scope hook only names the show's club here; the decision is the auth roles and scopes.
vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({ status: 'resolved', clubId: CLUB_B }),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    personId: mocks.personId,
    hasRole: (role: string) => mocks.roles.includes(role),
    userWithRoles: { scopes: mocks.scopes },
  }),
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
    mocks.roles = [UserRole.SECRETARY];
    mocks.scopes = [clubScope(UserRole.SECRETARY, CLUB_B)];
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

  it("offers Undo to a secretary of the show's club", () => {
    renderHistory([row()]);

    expect(screen.getByTestId('undo-submission-btn')).toBeInTheDocument();
  });

  it("hides Undo from a secretary of another club who is club admin of the show's club", () => {
    mocks.roles = [UserRole.SECRETARY, UserRole.CLUB_ADMIN];
    mocks.scopes = [clubScope(UserRole.SECRETARY, CLUB_A), clubScope(UserRole.CLUB_ADMIN, CLUB_B)];
    renderHistory([row()]);

    expect(screen.queryByTestId('undo-submission-btn')).not.toBeInTheDocument();
  });

  it('offers Undo to a site admin', () => {
    mocks.roles = [UserRole.SITE_ADMIN];
    mocks.scopes = [];
    renderHistory([row()]);

    expect(screen.getByTestId('undo-submission-btn')).toBeInTheDocument();
  });

  it('hides Undo from a club admin only, and keeps the history readable', () => {
    mocks.roles = [UserRole.CLUB_ADMIN];
    mocks.scopes = [clubScope(UserRole.CLUB_ADMIN, CLUB_B)];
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
