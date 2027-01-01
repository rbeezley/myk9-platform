/**
 * MYK9-3511 — a new-show draft is offered only to the account that made it, and sign-out
 * removes it from the device.
 */
import { WIZARD_STEP } from '@/store/wizardSteps';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useWizardStore } from '@/store/wizardStore';
import { clearWizardDraft } from '@/store/wizardStore.owner';
import { WIZARD_PERSIST_DEBOUNCE_MS } from '@/store/wizardStorage';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import { isShowDraftCleanupPending, markShowDraftSignedOut } from '@/store/showDraftCleanup';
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

// The stored session every tab shares; the draft is written only while it names the owner.
function signInOnDevice(userId: string) {
  localStorage.setItem(
    deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || ''),
    JSON.stringify({
      refresh_token: 'token',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: userId },
    })
  );
}

function signOutOnDevice() {
  localStorage.removeItem(deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || ''));
}

function saveDraftAs(ownerId: string | null) {
  if (ownerId) signInOnDevice(ownerId);
  useWizardStore.setState({ ownerId, currentStep: WIZARD_STEP.BASICS });
  useWizardStore.getState().updateShowData({ name: 'Spring Trial (A)' });
  useWizardStore.getState().setDirty(false);
}

// On Start there is no name field, so the store answers for what a Basics would show.
const shownName = () =>
  document.querySelector<HTMLInputElement>('#show-name')?.value ??
  useWizardStore.getState().show.name;

describe('ShowCreationWizardPage — whose draft it is', () => {
  beforeEach(async () => {
    Element.prototype.scrollIntoView = vi.fn<typeof Element.prototype.scrollIntoView>();
    auth.userId = 'account-a';
    localStorage.clear();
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

  it.each([
    ['its own account', 'account-a', 'account-a', 'Spring Trial (A)'],
    ['another account', 'account-a', 'account-b', ''],
    ['any account when saved with no owner', null, 'account-b', ''],
  ])('reloaded from the device, a draft is shown to %s only as expected', async (...args) => {
    const [, ownerId, viewer, expected] = args;
    saveDraftAs(ownerId);
    await vi.waitFor(() => expect(localStorage.getItem(STORAGE_KEY)).toContain('Spring Trial (A)'));
    const saved = localStorage.getItem(STORAGE_KEY)!;
    // A fresh tab: empty memory, with only what the device holds.
    signOutOnDevice();
    await clearWizardDraft();
    if (ownerId) signInOnDevice(ownerId);
    localStorage.setItem(STORAGE_KEY, saved);
    await useWizardStore.persist.rehydrate();
    expect(useWizardStore.getState().show.name).toBe('Spring Trial (A)');

    auth.userId = viewer;
    render(<ShowCreationWizardPage />);

    await vi.waitFor(() => expect(shownName()).toBe(expected));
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

  it("never writes judges' email or phone to the device", async () => {
    saveDraftAs('account-a');
    useWizardStore
      .getState()
      .addJudgeToShow('judge-1', { name: 'Pat Judge', email: 'pat@x.test', phone: '555-0100' });

    await vi.waitFor(() => expect(localStorage.getItem(STORAGE_KEY)).toContain('Pat Judge'));
    expect(localStorage.getItem(STORAGE_KEY)).not.toContain('pat@x.test');
    expect(localStorage.getItem(STORAGE_KEY)).not.toContain('555-0100');
  });

  it('a tab left open cannot write the draft back after sign-out', async () => {
    saveDraftAs('account-a');
    signOutOnDevice();
    await clearWizardDraft();

    // The other tab still holds account A's draft in memory and writes it.
    useWizardStore.setState({ ownerId: 'account-a' });
    useWizardStore.getState().updateShowData({ name: 'Stale Trial' });
    await new Promise(resolve => setTimeout(resolve, WIZARD_PERSIST_DEBOUNCE_MS * 2));

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('sign-out removes the draft from the device and from memory', async () => {
    saveDraftAs('account-a');
    await vi.waitFor(() => expect(localStorage.getItem(STORAGE_KEY)).toContain('Spring Trial (A)'));

    signOutOnDevice();
    await clearWizardDraft();

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(useWizardStore.getState().show.name).toBe('');
  });

  // MYK9-3556: a suspended tab holds an old draft and runs that sign-out's cleanup late.
  it.each([
    ['the next account', 'account-b'],
    ['the same account, signed in again', 'account-a'],
  ])('a late cleanup keeps the newer draft of %s, on disk and in the tab', async (_label, next) => {
    saveDraftAs(next);
    useWizardStore.getState().updateShowData({ name: 'Newer Trial' });
    await vi.waitFor(() => expect(localStorage.getItem(STORAGE_KEY)).toContain('Newer Trial'));
    const saved = localStorage.getItem(STORAGE_KEY)!;
    // The tab's memory is from before the sign-out, with a write it never finished.
    useWizardStore.setState({ ownerId: 'account-a' });
    useWizardStore.getState().updateShowData({ name: 'Old Trial' });

    await clearWizardDraft();
    await new Promise(resolve => setTimeout(resolve, WIZARD_PERSIST_DEBOUNCE_MS * 2));

    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    expect(useWizardStore.getState().show.name).toBe('Newer Trial');
    expect(useWizardStore.getState().ownerId).toBe(next);
  });

  // The device storage answers a failed read with "nothing there".
  it('a late cleanup whose read fails writes nothing over the newer draft', async () => {
    saveDraftAs('account-a');
    await vi.waitFor(() => expect(localStorage.getItem(STORAGE_KEY)).toContain('Spring Trial (A)'));
    const saved = localStorage.getItem(STORAGE_KEY)!;
    vi.spyOn(useWizardStore.persist.getOptions().storage!, 'getItem').mockResolvedValueOnce(null);

    await clearWizardDraft();
    await new Promise(resolve => setTimeout(resolve, WIZARD_PERSIST_DEBOUNCE_MS * 2));

    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
  });

  // MYK9-3556: the cleanup code did not load at sign-out, and the same account comes back.
  it('finishes a cleanup that never ran before showing the draft again', async () => {
    saveDraftAs('account-a');
    await vi.waitFor(() => expect(localStorage.getItem(STORAGE_KEY)).toContain('Spring Trial (A)'));
    signOutOnDevice();
    markShowDraftSignedOut('account-a');
    signInOnDevice('account-a');

    render(<ShowCreationWizardPage />);

    await vi.waitFor(() => expect(shownName()).toBe(''));
    expect(screen.queryByText(RESUME)).toBeNull();
    await vi.waitFor(() =>
      expect(localStorage.getItem(STORAGE_KEY) ?? '').not.toContain('Spring Trial (A)')
    );
    expect(isShowDraftCleanupPending('account-a')).toBe(false);
  });

  it('still owes a missed cleanup after a later one that had to keep the draft', async () => {
    saveDraftAs('account-a');
    signOutOnDevice();
    markShowDraftSignedOut('account-a');
    signInOnDevice('account-a');

    await clearWizardDraft();

    expect(isShowDraftCleanupPending('account-a')).toBe(true);
  });

  it('keeps the draft for a sign-out that arrives after the account is back', async () => {
    saveDraftAs('account-a');

    markShowDraftSignedOut('account-a');
    render(<ShowCreationWizardPage />);

    expect(await screen.findByText(RESUME)).toBeInTheDocument();
    expect(shownName()).toBe('Spring Trial (A)');
  });
});
