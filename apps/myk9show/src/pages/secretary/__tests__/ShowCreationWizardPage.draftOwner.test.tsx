/**
 * MYK9-3511 — a new-show draft is offered only to the account that made it, and sign-out
 * removes it from the device.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useWizardStore } from '@/store/wizardStore';
import { clearWizardDraft, redactWizardDraftContacts } from '@/store/wizardStore.owner';
import ShowCreationWizardPage from '../ShowCreationWizardPage';

const auth = vi.hoisted(() => ({ userId: 'account-a' }));
vi.mock('@/hooks/useAuthContext', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useAuthContext')>()),
  useAuthContext: () => ({
    user: { id: auth.userId },
    userWithRoles: null,
    hasRole: () => false,
    hasPermission: () => false,
  }),
}));

vi.mock('@/pages/secretary/ShowCreationWizard/useShowCreationWizardActions', () => ({
  useShowCreationWizardActions: () => ({ handleCreateShow: vi.fn() }),
}));
vi.mock('qrcode.react', () => ({ QRCodeSVG: () => <svg /> }));
vi.mock('react-router-dom', async () => ({
  ...(await vi.importActual('react-router-dom')),
  useNavigate: () => vi.fn(),
  useSearchParams: () => [new URLSearchParams()],
}));

const RESUME = 'Picking up where you left off';
const STORAGE_KEY = 'myk9show-wizard-storage';

function saveDraftAs(ownerId: string | null) {
  useWizardStore.setState({ ownerId });
  useWizardStore.getState().updateShowData({ name: 'Spring Trial (A)' });
  useWizardStore.getState().setDirty(false);
}

const shownName = () => document.querySelector<HTMLInputElement>('#show-name')?.value;

describe('ShowCreationWizardPage — whose draft it is', () => {
  beforeEach(async () => {
    Element.prototype.scrollIntoView = vi.fn<typeof Element.prototype.scrollIntoView>();
    auth.userId = 'account-a';
    await clearWizardDraft();
  });

  it('offers the draft back to the account that made it', async () => {
    saveDraftAs('account-a');
    render(<ShowCreationWizardPage />);

    expect(await screen.findByText(RESUME)).toBeInTheDocument();
    expect(shownName()).toBe('Spring Trial (A)');
  });

  it.each([
    ['another account', 'account-a'],
    ['nobody (saved before drafts had an owner)', null],
  ])('does not offer a draft made by %s', async (_label, ownerId) => {
    saveDraftAs(ownerId);
    auth.userId = 'account-b';
    render(<ShowCreationWizardPage />);

    await vi.waitFor(() => expect(shownName()).toBe(''));
    expect(screen.queryByText(RESUME)).toBeNull();
    expect(useWizardStore.getState().ownerId).toBe('account-b');
  });

  it("drops another account's draft set aside for an edit visit", async () => {
    saveDraftAs('account-a');
    const { show } = useWizardStore.getState();
    useWizardStore.getState().loadEditDraft({ show: { ...show, name: 'Existing' }, trials: [] });
    auth.userId = 'account-b';
    render(<ShowCreationWizardPage />);

    await vi.waitFor(() => expect(shownName()).toBe(''));
    expect(useWizardStore.getState().parkedCreateDraft).toBeNull();
  });

  it('any sign-out takes judge contacts off the device and keeps the rest', async () => {
    saveDraftAs('account-a');
    const judge = { name: 'Pat Judge', email: 'pat@example.test', phone: '555-0100' };
    useWizardStore.getState().addJudgeToShow('judge-1', judge);
    const { show } = useWizardStore.getState();
    useWizardStore.getState().loadEditDraft({
      show: { ...show, name: 'Existing' },
      judgeDetails: { 'judge-2': judge },
    });

    await redactWizardDraftContacts();

    const state = useWizardStore.getState();
    const redacted = { name: 'Pat Judge', email: '', phone: '' };
    expect(state.judgeDetails['judge-2']).toEqual(redacted);
    expect(state.parkedCreateDraft?.judgeDetails['judge-1']).toEqual(redacted);
    await vi.waitFor(() => expect(localStorage.getItem(STORAGE_KEY)).toContain('Pat Judge'));
    expect(localStorage.getItem(STORAGE_KEY)).toContain('Spring Trial (A)');
    expect(localStorage.getItem(STORAGE_KEY)).not.toContain('555-0100');
  });

  it('sign-out removes the draft from the device and from memory', async () => {
    saveDraftAs('account-a');
    await vi.waitFor(() => expect(localStorage.getItem(STORAGE_KEY)).toContain('Spring Trial (A)'));

    await clearWizardDraft();

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(useWizardStore.getState().show.name).toBe('');
    expect(useWizardStore.getState().ownerId).toBeNull();
  });
});
