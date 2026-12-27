import { render, screen } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineReadyBadge } from './OfflineReadyBadge';
import { resetAutoSaveAttempts } from './autoSaveAttempts';

const { hookState, primeSpy } = vi.hoisted(() => ({
  hookState: {
    readiness: null as { ready: boolean; missing: string[]; asOf: number | null } | null,
    checking: false,
    priming: false,
    primeFailed: false,
  },
  primeSpy: vi.fn(async () => {}),
}));

vi.mock('./useOfflineReadiness', () => ({
  useOfflineReadiness: () => ({ ...hookState, prime: primeSpy }),
}));

vi.mock('@/features/unsent-copy/SaveUnsentCopyButton', () => ({
  SaveUnsentCopyButton: () => null,
}));

const { held } = vi.hoisted(() => ({ held: { count: 0, reopen: vi.fn(async () => 1) } }));
vi.mock('@/features/replication-conflicts/heldConflictStore', () => ({
  useHeldConflictCount: () => held.count,
}));
vi.mock('@/features/replication-conflicts/heldConflicts', () => ({
  reopenHeldConflicts: held.reopen,
}));

const { network } = vi.hoisted(() => ({ network: { isOnline: true } }));
vi.mock('@/lib/networkUtils', () => ({ useOnlineStatus: () => network.isOnline }));

describe('OfflineReadyBadge', () => {
  beforeEach(() => {
    network.isOnline = true;
    held.count = 0;
    resetAutoSaveAttempts();
    vi.clearAllMocks();
    hookState.readiness = null;
    hookState.checking = false;
    hookState.priming = false;
    hookState.primeFailed = false;
  });

  it('renders nothing while readiness is unknown', () => {
    const { container } = render(<OfflineReadyBadge showId="show-1" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a ready status with the as-of time when the device is primed', () => {
    hookState.readiness = { ready: true, missing: [], asOf: Date.parse('2026-08-18T18:00:00Z') };

    render(<OfflineReadyBadge showId="show-1" />);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Offline copy: saved on this device');
    expect(status.getAttribute('title')).toMatch(/oldest part was saved/i);
  });

  it('renders a not-ready BUTTON that primes the show on click', async () => {
    hookState.readiness = { ready: false, missing: ['classes'], asOf: null };

    render(<OfflineReadyBadge showId="show-1" />);

    const button = screen.getByRole('button', { name: 'Save for show day' });
    await userEvent.click(button);

    expect(primeSpy).toHaveBeenCalledTimes(1);
  });

  it('names the missing signals for diagnosis on the not-ready badge (MYK9-766)', () => {
    hookState.readiness = { ready: false, missing: ['entries', 'classes'], asOf: null };

    render(<OfflineReadyBadge showId="show-1" />);

    expect(screen.getByRole('button', { name: 'Save for show day' })).toHaveAttribute(
      'data-offline-missing',
      'entries,classes'
    );
  });

  it('names the action in visible text, not only in the hover title', () => {
    // This badge is the recovery control on ringside tablets, where there is no
    // hover at all. "Not offline ready" stated the problem; what tapping would
    // do lived only in `title`, so on the devices that need it most the control
    // never explained itself. INTENT bans hover-only interactions outright.
    hookState.readiness = { ready: false, missing: ['classes'], asOf: null };

    render(<OfflineReadyBadge showId="show-1" />);

    expect(screen.getByRole('status')).toHaveTextContent('Offline copy: not saved on this device');
    expect(screen.getByRole('button')).toHaveTextContent('Save for show day');
  });

  it('keeps the visible label inside the accessible name (WCAG 2.5.3)', () => {
    // An aria-label here would REPLACE the name with a sentence that shares no
    // words with the visible text, so a speech-input user saying what they see
    // could not activate it. The detail belongs in `title`, as a description.
    hookState.readiness = { ready: false, missing: ['classes'], asOf: null };

    render(<OfflineReadyBadge showId="show-1" />);

    const button = screen.getByRole('button');
    expect(button).not.toHaveAttribute('aria-label');
    expect(button.getAttribute('title')).toMatch(/save the show to this device/i);
  });

  it('shows a preparing state while priming', () => {
    hookState.readiness = { ready: false, missing: ['entries'], asOf: null };
    hookState.priming = true;

    render(<OfflineReadyBadge showId="show-1" />);

    expect(screen.getByRole('button', { name: /saving to this device/i })).toBeDisabled();
  });

  it('is one sentence and exactly one action, with the sync note folded in (MYK9-1282)', () => {
    hookState.readiness = { ready: false, missing: ['classes'], asOf: null };

    render(<OfflineReadyBadge showId="show-1" note="All changes saved" />);

    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByText('All changes saved')).toBeInTheDocument();
    expect(screen.queryByText(/not offline ready|save now/i)).not.toBeInTheDocument();
  });

  it('folds the note into the ready sentence too, and shows it alone while readiness is unknown', () => {
    hookState.readiness = { ready: true, missing: [], asOf: null };
    const { rerender } = render(<OfflineReadyBadge showId="show-1" note="All changes saved" />);
    // jsdom reads no CSS, so both forms are in the text: the long one hides below `sm`, the
    // short one from `sm` up (MYK9-2969), and only one is ever shown.
    expect(screen.getByRole('status')).toHaveTextContent(
      'Offline copy: saved on this deviceSaved on this device·All changes saved'
    );
    expect(screen.getByText('Saved on this device')).toHaveClass('sm:hidden');
    expect(screen.getByText('Offline copy: saved on this device')).toHaveClass('max-sm:hidden');

    hookState.readiness = null;
    rerender(<OfflineReadyBadge showId="show-1" note="All changes saved" />);
    expect(screen.getByRole('status')).toHaveTextContent('All changes saved');
    expect(screen.queryByText(/offline copy/i)).not.toBeInTheDocument();
  });

  it('keeps the note inside the status region in both branches so it is announced', () => {
    hookState.readiness = { ready: false, missing: ['classes'], asOf: null };
    const { rerender } = render(
      <OfflineReadyBadge showId="show-1" note="Some changes need attention" />
    );
    expect(screen.getByRole('status')).toHaveTextContent('Some changes need attention');
    expect(screen.getByRole('button')).not.toHaveTextContent('Some changes need attention');

    hookState.readiness = { ready: true, missing: [], asOf: null };
    rerender(<OfflineReadyBadge showId="show-1" note="Some changes need attention" />);
    expect(screen.getByRole('status')).toHaveTextContent('Some changes need attention');
  });

  it('after a failed save says so and offers Try again (primeFailed)', () => {
    hookState.readiness = { ready: false, missing: ['classes'], asOf: null };
    hookState.primeFailed = true;

    render(<OfflineReadyBadge showId="show-1" />);

    expect(screen.getByRole('status')).toHaveTextContent("Couldn't save the offline copy");
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('keeps a failed save on screen on a phone, but folds the routine reminder to the amber button (MYK9-2969)', () => {
    hookState.readiness = { ready: false, missing: ['classes'], asOf: null };
    hookState.primeFailed = true;
    const { rerender } = render(<OfflineReadyBadge showId="show-1" />);
    expect(screen.getByText("Couldn't save the offline copy")).not.toHaveClass('max-sm:sr-only');

    hookState.primeFailed = false;
    rerender(<OfflineReadyBadge showId="show-1" />);
    expect(screen.getByText('Offline copy: not saved on this device')).toHaveClass(
      'max-sm:sr-only'
    );
  });

  it('reads cleanly when a ready device is offline (no doubled "Offline")', () => {
    hookState.readiness = { ready: true, missing: [], asOf: null };

    render(<OfflineReadyBadge showId="show-1" note="Offline · 2 changes saved on this device" />);

    expect(screen.getByRole('status').textContent).toBe(
      'Offline copy: saved on this deviceSaved on this device·Offline · 2 changes saved on this device'
    );
  });

  describe('outside the prompt window (MYK9-1621)', () => {
    it('shows no amber sentence but keeps a quiet, primable Save for show day button', async () => {
      hookState.readiness = { ready: false, missing: ['classes'], asOf: null };

      render(<OfflineReadyBadge showId="show-1" inPromptWindow={false} />);

      expect(screen.queryByText(/not saved on this device/i)).not.toBeInTheDocument();
      const button = screen.getByRole('button', { name: 'Save for show day' });
      expect(button.className).toContain('min-h-11');
      expect(button.className).not.toContain('warning');
      await userEvent.click(button);
      expect(primeSpy).toHaveBeenCalledTimes(1);
    });

    it('still shows the sync note', () => {
      hookState.readiness = { ready: false, missing: ['classes'], asOf: null };

      render(
        <OfflineReadyBadge
          showId="show-1"
          inPromptWindow={false}
          note="Some changes need attention"
          noteNeedsAttention
        />
      );

      expect(screen.getByRole('status')).toHaveTextContent('Some changes need attention');
      expect(screen.getByRole('button', { name: 'Save for show day' })).toBeInTheDocument();
    });

    it('keeps the failure message after a failed save', () => {
      hookState.readiness = { ready: false, missing: ['classes'], asOf: null };
      hookState.primeFailed = true;

      render(<OfflineReadyBadge showId="show-1" inPromptWindow={false} />);

      expect(screen.getByRole('status')).toHaveTextContent("Couldn't save the offline copy");
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });

    it('leaves the ready state unchanged', () => {
      hookState.readiness = { ready: true, missing: [], asOf: null };

      render(<OfflineReadyBadge showId="show-1" inPromptWindow={false} note="All changes saved" />);

      const status = screen.getByRole('status');
      expect(status).toHaveTextContent('Offline copy: saved on this device');
      expect(status).toHaveTextContent('All changes saved');
    });

    it('shows the amber prompt inside the window', () => {
      hookState.readiness = { ready: false, missing: ['classes'], asOf: null };

      render(<OfflineReadyBadge showId="show-1" inPromptWindow />);

      expect(screen.getByText('Offline copy: not saved on this device')).toBeInTheDocument();
    });
  });

  describe('MYK9-1744 offline variant', () => {
    beforeEach(() => {
      hookState.readiness = { ready: true, missing: [], asOf: Date.parse('2026-08-18T18:00:00Z') };
    });

    it('stays green with the readiness wording online, passing the note through', () => {
      render(<OfflineReadyBadge showId="show-1" note="All changes saved" />);
      const status = screen.getByRole('status');
      expect(status).toHaveTextContent('Offline copy: saved on this device');
      expect(status).toHaveTextContent('All changes saved');
      expect(status.className).toContain('text-success');
      expect(status.className).not.toContain('text-warning');
    });

    it('turns amber with the offline note and pending count while offline', () => {
      network.isOnline = false;
      render(<OfflineReadyBadge showId="show-1" note="Offline · 2 changes saved on this device" />);
      const status = screen.getByRole('status');
      expect(status).toHaveTextContent('Offline · 2 changes saved on this device');
      expect(status).not.toHaveTextContent('Offline copy');
      expect(status.className).toContain('text-warning');
      expect(status.className).not.toContain('text-success');
    });

    it('falls back to the offline wording when no note is passed', () => {
      network.isOnline = false;
      render(<OfflineReadyBadge showId="show-1" />);
      expect(screen.getByRole('status')).toHaveTextContent('Offline · scores saved on this device');
    });
  });

  describe('automatic save for show-day staff (MYK9-1994)', () => {
    it('stays quiet when a save it started itself fails before the prompt window', () => {
      const props = { showId: 'show-1', autoSaveKey: 'early', inPromptWindow: false };
      const { rerender } = render(<OfflineReadyBadge {...props} />);
      hookState.primeFailed = true;
      rerender(<OfflineReadyBadge {...props} />);

      expect(primeSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByText("Couldn't save the offline copy")).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save for show day' })).toBeInTheDocument();
    });

    it('stays quiet when a save of its own fails after an earlier press', async () => {
      network.isOnline = false;
      const props = { showId: 'show-1', autoSaveKey: 'later', inPromptWindow: false };
      const { rerender } = render(<OfflineReadyBadge {...props} />);
      await userEvent.click(screen.getByRole('button', { name: 'Save for show day' }));
      network.isOnline = true;
      rerender(<OfflineReadyBadge {...props} />);
      hookState.primeFailed = true;
      rerender(<OfflineReadyBadge {...props} />);

      expect(primeSpy).toHaveBeenCalledTimes(2);
      expect(screen.queryByText("Couldn't save the offline copy")).not.toBeInTheDocument();
    });

    it('says so when a save the user pressed fails before the prompt window', async () => {
      const props = { showId: 'show-1', autoSaveKey: 'pressed', inPromptWindow: false };
      const { rerender } = render(<OfflineReadyBadge {...props} />);
      await userEvent.click(screen.getByRole('button', { name: 'Save for show day' }));
      hookState.primeFailed = true;
      rerender(<OfflineReadyBadge {...props} />);

      expect(screen.getByRole('status')).toHaveTextContent("Couldn't save the offline copy");
    });

    beforeEach(() => {
      hookState.readiness = { ready: false, missing: ['classes'], asOf: null };
    });

    it('saves the offline copy once, without a click, when it has a key', () => {
      const { rerender } = render(<OfflineReadyBadge showId="show-1" autoSaveKey="u1:in:show-1" />);
      expect(primeSpy).toHaveBeenCalledTimes(1);
      rerender(<OfflineReadyBadge showId="show-1" autoSaveKey="u1:in:show-1" />);
      expect(primeSpy).toHaveBeenCalledTimes(1);
    });

    it('does not start another save when the header remounts', () => {
      const first = render(<OfflineReadyBadge showId="show-1" autoSaveKey="u1:in:show-1" />);
      first.unmount();
      render(<OfflineReadyBadge showId="show-1" autoSaveKey="u1:in:show-1" />);
      expect(primeSpy).toHaveBeenCalledTimes(1);
    });

    it('saves again after a new sign-in, which is a new key', () => {
      render(<OfflineReadyBadge showId="show-1" autoSaveKey="u1:in-1:show-1" />).unmount();
      render(<OfflineReadyBadge showId="show-1" autoSaveKey="u1:in-2:show-1" />);
      expect(primeSpy).toHaveBeenCalledTimes(2);
    });

    it('does not retry in a loop after a failed save, and keeps the Try again button', () => {
      hookState.primeFailed = true;
      const { rerender } = render(<OfflineReadyBadge showId="show-1" autoSaveKey="k" />);
      rerender(<OfflineReadyBadge showId="show-1" autoSaveKey="k" />);
      expect(primeSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });

    it('waits for a connection, then saves', () => {
      network.isOnline = false;
      const { rerender } = render(<OfflineReadyBadge showId="show-1" autoSaveKey="k" />);
      expect(primeSpy).not.toHaveBeenCalled();
      network.isOnline = true;
      rerender(<OfflineReadyBadge showId="show-1" autoSaveKey="k" />);
      expect(primeSpy).toHaveBeenCalledTimes(1);
    });

    it('does nothing without a key or when the copy is already saved', () => {
      render(<OfflineReadyBadge showId="show-1" />);
      expect(primeSpy).not.toHaveBeenCalled();
      hookState.readiness = { ready: true, missing: [], asOf: null };
      render(<OfflineReadyBadge showId="show-1" autoSaveKey="other" />);
      expect(primeSpy).not.toHaveBeenCalled();
    });

    it('shows the outside-the-window save as a bordered button with an icon', () => {
      render(<OfflineReadyBadge showId="show-1" inPromptWindow={false} />);
      const button = screen.getByRole('button', { name: 'Save for show day' });
      expect(button.className).toContain('border');
      expect(button.querySelector('svg')).not.toBeNull();
    });
  });

  describe('a change held for a choice (MYK9-1995)', () => {
    it('shows the choice as a button beside, not instead of, the device status', async () => {
      hookState.readiness = { ready: true, missing: [], asOf: null };
      held.count = 1;
      render(
        <OfflineReadyBadge showId="show-1" note="Some changes need attention" noteNeedsAttention />
      );
      const choice = screen.getByRole('button', { name: '1 change needs your choice' });
      expect(screen.getByRole('status')).toHaveTextContent('Some changes need attention');
      expect(screen.getByRole('status')).not.toContainElement(choice);
      await userEvent.click(choice);
      expect(held.reopen).toHaveBeenCalledWith('show-1');
    });

    it('shows the choice while offline, with the offline line intact', () => {
      hookState.readiness = { ready: true, missing: [], asOf: null };
      network.isOnline = false;
      held.count = 2;
      render(<OfflineReadyBadge showId="show-1" note="Offline · 3 changes saved on this device" />);
      expect(
        screen.getByRole('button', { name: '2 changes need your choice' })
      ).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Offline · 3 changes saved');
    });

    it('shows no button when nothing is held', () => {
      hookState.readiness = { ready: true, missing: [], asOf: null };
      render(<OfflineReadyBadge showId="show-1" note="1 change saved on this device" />);
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });
  });
});

describe('the show header’s quiet form (MYK9-3428)', () => {
  beforeEach(() => {
    network.isOnline = true;
    held.count = 0;
    resetAutoSaveAttempts();
    hookState.readiness = { ready: true, missing: [], asOf: null };
    hookState.primeFailed = false;
  });

  const quiet = (note: string, allSaved: boolean, needsAttention = false) => (
    <OfflineReadyBadge
      showId="show-1"
      note={note}
      allSaved={allSaved}
      noteNeedsAttention={needsAttention}
      quietWhenSaved
    />
  );

  it('says only "Saved" and opens the detail on tap', async () => {
    render(quiet('All changes saved', true));

    expect(screen.getByRole('status').textContent).toBe('Saved');
    const saved = screen.getByRole('button', { name: 'Saved' });
    expect(saved.className).toContain('min-h-11');
    await userEvent.click(saved);
    expect(await screen.findByText('Saved on this device')).toBeInTheDocument();
    expect(screen.getByText(/All changes saved\. This show and your permissions/)).toBeVisible();
  });

  it.each([
    ['1 change saved on this device', false],
    ['Some changes need attention', true],
  ])('says "%s" in words instead of "Saved"', (note, needsAttention) => {
    render(quiet(note, false, needsAttention));

    expect(screen.getByRole('status').textContent).toBe(note);
    expect(screen.queryByRole('button', { name: 'Saved' })).not.toBeInTheDocument();
  });

  it('drops "Saved" while a change waits for a choice', () => {
    held.count = 1;
    render(quiet('All changes saved', true));

    expect(screen.getByRole('button', { name: '1 change needs your choice' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Saved' })).not.toBeInTheDocument();
  });

  it('draws an amber chip while offline', () => {
    network.isOnline = false;
    render(quiet('Offline · 3 changes saved on this device', false));

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Offline · 3 changes saved on this device');
    expect(status.className).toContain('bg-warning/10');
  });

  it('does not repeat "All changes saved" beside the not-saved warning', () => {
    hookState.readiness = { ready: false, missing: ['classes'], asOf: null };
    render(quiet('All changes saved', true));

    expect(screen.getByText('Offline copy: not saved on this device')).toBeInTheDocument();
    expect(screen.queryByText('All changes saved')).not.toBeInTheDocument();
  });
});
