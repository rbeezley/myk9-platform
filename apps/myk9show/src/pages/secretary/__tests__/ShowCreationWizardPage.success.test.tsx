import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, act, waitFor } from '@testing-library/react';
import type { ShowPasscodes } from '@myk9/core';
import { render } from '@/test/utils/testUtils';
import { mockSupabase } from '@/test/mocks/supabase';
import ShowCreationWizardPage from '../ShowCreationWizardPage';

// Capture the onCreated callback the page passes to the hook so we can
// trigger it directly in tests — avoids navigating through wizard steps.
// Signature mirrors useShowCreationWizardActions: the hook calls back with
// (showId, showName, passcodes) where passcodes are the server-generated
// plaintexts returned by insert_show_passcodes (PR #375 removed the legacy
// client-side derivation from showId).
let capturedOnCreated:
  | ((
      id: string,
      name: string,
      passcodes: ShowPasscodes | null,
      passcodeError?: string | null
    ) => void)
  | undefined;

// These tests are about the wizard itself; draft ownership is ShowCreationWizardPage.draftOwner.
vi.mock('@/pages/secretary/ShowCreationWizard/useOwnedWizardDraft', () => ({
  useOwnedWizardDraft: () => true,
}));

vi.mock('@/pages/secretary/ShowCreationWizard/useShowCreationWizardActions', () => ({
  useShowCreationWizardActions: (opts: {
    onCreated?: (
      id: string,
      name: string,
      passcodes: ShowPasscodes | null,
      passcodeError?: string | null
    ) => void;
    setIsLoading: (v: boolean) => void;
  }) => {
    capturedOnCreated = opts.onCreated;
    return {
      handleCreateShow: vi.fn(),
      handleSaveProgress: vi.fn(),
    };
  },
}));

// Sample server-issued plaintexts — what insert_show_passcodes would return.
// Role-letter prefix matches the alphabet defined in @myk9/core/passcodes
// (admin=a, judge=j, steward=s, exhibitor=e); the remaining chars are
// arbitrary fixture data, not derived from showId.
const FIXTURE_PASSCODES: ShowPasscodes = {
  admin: 'ax7k2',
  judge: null,
  steward: 'sp3n8',
  exhibitor: 'eh5d1',
};

vi.mock('qrcode.react', () => ({
  QRCodeSVG: () => <svg data-testid="qr-code" />,
}));

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => ({
  ...(await vi.importActual('react-router-dom')),
  useNavigate: () => mockNavigate,
  useSearchParams: () => [new URLSearchParams()],
}));

describe('ShowCreationWizardPage success overlay', () => {
  beforeEach(() => {
    mockNavigate.mockReset();
    capturedOnCreated = undefined;
    // insert_show_passcodes returns no judge code; the card re-reads the saved list for them.
    mockSupabase.rpc.mockImplementation(((fn: string) =>
      Promise.resolve(
        fn === 'get_show_access_codes'
          ? {
              data: [
                { role: 'admin', passcode: FIXTURE_PASSCODES.admin, recoverable: true },
                {
                  role: 'judge',
                  passcode: 'jm9q4',
                  recoverable: true,
                  person_id: 'person-ada',
                  judge_display_name: 'Ada Lovelace',
                },
                { role: 'steward', passcode: FIXTURE_PASSCODES.steward, recoverable: true },
                { role: 'exhibitor', passcode: FIXTURE_PASSCODES.exhibitor, recoverable: true },
              ],
              error: null,
            }
          : { data: null, error: null }
      )) as unknown as typeof mockSupabase.rpc);
  });

  it('shows the success overlay with server-issued passcodes after show creation', async () => {
    render(<ShowCreationWizardPage />);

    // Simulate the hook calling onCreated after a successful save.
    // The third arg models the plaintexts returned by insert_show_passcodes;
    // they are forwarded into ShowAccessCodesCard's `passcodes` prop and
    // rendered verbatim. The legacy `generatePasscodesFromShowId` fallback
    // was removed in PR #375 because the server now stores random hashed
    // codes that no derivation could match.
    act(() => {
      capturedOnCreated?.(
        '63165809-e025-25c6-6cf9-979f63165809',
        'Spring Trial',
        FIXTURE_PASSCODES
      );
    });

    expect(screen.getByText('Show Created!')).toBeInTheDocument();
    expect(screen.getByText('Spring Trial')).toBeInTheDocument();
    expect(screen.getByText(FIXTURE_PASSCODES.admin)).toBeInTheDocument();
    // The creation call returns no judge code; the card re-reads the list and names each judge.
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('jm9q4')).toBeInTheDocument();
    expect(screen.getByText(FIXTURE_PASSCODES.steward)).toBeInTheDocument();
    expect(screen.getByText(FIXTURE_PASSCODES.exhibitor)).toBeInTheDocument();
  });

  it('explains ringside code sharing and keeps code copying available', async () => {
    const { user } = render(<ShowCreationWizardPage />);
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);

    act(() => {
      capturedOnCreated?.(
        '63165809-e025-25c6-6cf9-979f63165809',
        'Spring Trial',
        FIXTURE_PASSCODES
      );
    });

    const overlay = screen.getByRole('heading', { name: /show created!/i }).closest('div.fixed');
    expect(overlay).not.toBeNull();
    expect(overlay).toHaveClass('max-h-[100dvh]', 'overflow-y-auto');
    expect(overlay?.firstElementChild).toHaveClass(
      'min-h-full',
      'flex-col',
      'justify-center',
      'p-4',
      'sm:p-8'
    );
    expect(screen.getByRole('button', { name: /review & publish show/i })).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', {
          name: /^copy (admin|ada lovelace|steward|exhibitor) code$/i,
        })
      ).toHaveLength(4)
    );

    expect(
      screen.getByRole('heading', { name: /role-specific access codes/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /the judge and steward codes are ringside access codes for assigned judges and stewards to open the ringside scoring tools/i
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(/share judge and steward codes only with assigned show officials/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/admin and exhibitor codes are for their named roles/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/do not replace normal myk9show account or exhibitor sign-in/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Copy Steward code' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(FIXTURE_PASSCODES.steward));
  });

  it('opens the created show so the secretary can review and publish it', async () => {
    const { user } = render(<ShowCreationWizardPage />);

    act(() => {
      capturedOnCreated?.(
        '63165809-e025-25c6-6cf9-979f63165809',
        'Spring Trial',
        FIXTURE_PASSCODES
      );
    });

    await user.click(screen.getByRole('button', { name: /review & publish show/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/shows/63165809-e025-25c6-6cf9-979f63165809');
  });

  it('opens the chosen finish-setup row after clearing the wizard', async () => {
    const { user } = render(<ShowCreationWizardPage />);

    act(() => {
      capturedOnCreated?.('show-9', 'Spring Trial', FIXTURE_PASSCODES);
    });

    await user.click(screen.getByRole('link', { name: /premium list/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/shows/show-9?edit=true&editTab=premium');
  });

  it('keeps passcode management available when initial generation fails', () => {
    render(<ShowCreationWizardPage />);

    act(() => {
      capturedOnCreated?.(
        '63165809-e025-25c6-6cf9-979f63165809',
        'Spring Trial',
        null,
        'Could not generate show access codes. Please try again below.'
      );
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not generate show access codes. Please try again below.'
    );
    expect(screen.getByRole('button', { name: /generate new codes/i })).toBeInTheDocument();
  });
});
