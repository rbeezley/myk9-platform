/**
 * MYK9-3511 — a new-show draft is offered only to the account that made it, and sign-out
 * removes it from the device.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useWizardStore } from '@/store/wizardStore';
import { clearWizardDraft } from '@/store/wizardStore.owner';
import { WIZARD_PERSIST_DEBOUNCE_MS } from '@/store/wizardStorage';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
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

function saveDraftAs(ownerId: string | null) {
  if (ownerId) signInOnDevice(ownerId);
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
    await clearWizardDraft();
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
    await clearWizardDraft();
    localStorage.removeItem(deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || ''));

    // The other tab still holds account A's draft in memory and writes it.
    useWizardStore.setState({ ownerId: 'account-a' });
    useWizardStore.getState().updateShowData({ name: 'Stale Trial' });
    await new Promise(resolve => setTimeout(resolve, WIZARD_PERSIST_DEBOUNCE_MS * 2));

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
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
