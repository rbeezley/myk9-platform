/**
 * MYK9-88 — the toaster must not cover the control beneath it, and must not
 * carry a stale CTA onto an unrelated screen.
 *
 * The audit's data loss needed BOTH: the toast sat on "Save Changes" (so the
 * tap missed) and it was stale (so the tap navigated somewhere the message no
 * longer explained). Each is asserted separately here, because fixing one and
 * not the other still loses the edit.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom';
import { toast, useSonner } from 'sonner';
import { AppToaster } from '../AppToaster';
import { PAGE_SCOPED_TOAST_ID_PREFIX } from '../toastScope';
import { useActionBarStore } from '@/store/actionBarStore';
import { showUndoToast } from '@/lib/undoToast';

beforeEach(() => {
  useActionBarStore.setState({ heights: {} });
  toast.dismiss();
});

// These tests mock Date.now to age a toast past the grace window. Restoring
// inline is not enough: an assertion that throws first skips the restore and
// leaks a +5s clock into every later test in the same shard, where it surfaces
// as an unrelated failure in an unrelated file.
afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * The sonner viewport publishes its resolved offsets as CSS custom properties
 * (`--offset-bottom`, `--mobile-offset-bottom`) — but it only renders that
 * element once a toast exists. Before then there is just an empty <section>,
 * so a query without a live toast reads '' and would pass any "not present"
 * assertion vacuously.
 */
async function toasterOffset(container: HTMLElement): Promise<string> {
  toast('probe');
  await waitFor(() => {
    expect(container.querySelector('[data-sonner-toaster]')).not.toBeNull();
  });
  return container.querySelector('[data-sonner-toaster]')!.getAttribute('style') ?? '';
}

/**
 * AppToaster stamps each toast's age in an effect keyed on its own `useSonner`
 * state, which can commit a render after sonner's DOM shows the text. Mocking
 * Date.now in that gap stamps the toast as brand new, so nothing is dismissed.
 * This probe subscribes the same way, so waiting on its count means the
 * toasts reached the same commit before the clock is moved.
 */
function ToastCount() {
  const { toasts } = useSonner();
  return <span data-testid="toast-count">{toasts.length}</span>;
}

async function toastsTracked(count: number) {
  await waitFor(() => expect(screen.getByTestId('toast-count')).toHaveTextContent(String(count)));
  // Let that commit's effects (the age stamping) run before the caller moves the clock.
  await act(async () => {});
}

function Harness({ initial = '/a' }: { initial?: string }) {
  return (
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route path="/a" element={<Jumper to="/b" />} />
        <Route path="/b" element={<div>page b</div>} />
      </Routes>
      <AppToaster />
      <ToastCount />
    </MemoryRouter>
  );
}

function Jumper({ to }: { to: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(to)}>
      go
    </button>
  );
}

function FilterJumper() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate('/a?filter=updated', { replace: true })}>
      filter
    </button>
  );
}

describe('AppToaster', () => {
  it('sits at the safe-area inset when no action bar is mounted', async () => {
    const { container } = render(<Harness />);
    const style = await toasterOffset(container);
    expect(style).toContain('--offset-bottom: max(1rem, env(safe-area-inset-bottom))');
    // No bar mounted means no extra pixels reserved.
    expect(style).not.toMatch(/--offset-bottom:[^;]*\+\s*\d+px/);
    // Sonner's default slide is untouched without a bar.
    expect(container.querySelector('[data-sonner-toaster]')).not.toHaveClass('myk9-sonner-lifted');
  });

  it('lifts above a mounted action bar, on desktop and mobile alike', async () => {
    const { container } = render(<Harness />);
    act(() => useActionBarStore.getState().setHeight('panel', 72));
    const style = await toasterOffset(container);
    // 72px bar + 12px gap. Both offsets matter: the audit's loss happened on a
    // 390px-wide phone, which reads --mobile-offset-bottom.
    expect(style).toContain('--offset-bottom: calc(max(1rem, env(safe-area-inset-bottom)) + 84px)');
    expect(style).toContain(
      '--mobile-offset-bottom: calc(max(1rem, env(safe-area-inset-bottom)) + 84px)'
    );
    // Lifted state hook: index.css swaps the slide for a fade (no pass through the bar).
    expect(container.querySelector('[data-sonner-toaster]')).toHaveClass('myk9-sonner-lifted');
  });

  it('drops back down when the action bar unmounts', async () => {
    const { container } = render(<Harness />);
    act(() => useActionBarStore.getState().setHeight('panel', 72));
    expect(await toasterOffset(container)).toContain('+ 84px');

    act(() => useActionBarStore.getState().unregister('panel'));
    await waitFor(() => {
      const style = container.querySelector('[data-sonner-toaster]')!.getAttribute('style') ?? '';
      expect(style).not.toMatch(/--offset-bottom:[^;]*\+\s*\d+px/);
    });
  });

  it('clears a STALE toast when the route changes', async () => {
    render(<Harness />);
    toast('Enter a show');
    expect(await screen.findByText('Enter a show')).toBeInTheDocument();
    await toastsTracked(1);

    // Age it past the navigation-feedback grace window: this is the audit's
    // scenario, a CTA left over from an earlier screen rather than feedback
    // about the navigation now happening.
    const realNow = Date.now;
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 5_000);

    screen.getByRole('button', { name: 'go' }).click();

    // It must not remain clickable over the next screen.
    await waitFor(() => {
      expect(screen.queryByText('Enter a show')).not.toBeInTheDocument();
    });
    vi.mocked(Date.now).mockRestore();
  });

  // MYK9-2773: the Undo toast runs on its own clock with no sonner timer, but it still belongs
  // to the page that raised it, and leaving that page is when the change stands.
  it('clears a stale Undo on a page change, and the change stands', async () => {
    const onStood = vi.fn();
    render(<Harness />);
    showUndoToast({ message: 'Juni marked absent', onUndo: vi.fn(), onStood });
    expect(await screen.findByText('Juni marked absent')).toBeInTheDocument();
    await toastsTracked(1);

    const realNow = Date.now;
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 5_000);

    screen.getByRole('button', { name: 'go' }).click();

    await waitFor(() => {
      expect(screen.queryByText('Juni marked absent')).not.toBeInTheDocument();
    });
    expect(onStood).toHaveBeenCalledTimes(1);
    vi.mocked(Date.now).mockRestore();
  });

  it('keeps a toast raised as part of the navigating action', async () => {
    // Deleting a record raises "Deleted" and then navigates away in the same
    // tick. A blanket dismiss on route change swallows the only confirmation
    // the user ever gets — Codex caught this on the first cut.
    //
    // Asserted on the DISMISS CALL, not on the DOM: sonner animates a toast out,
    // so the node lingers and `getByText` still finds it for a beat. A DOM
    // assertion here passes against the blanket-dismiss bug — verified, which
    // is the only reason this test is written this way.
    render(<Harness />);
    const dismiss = vi.spyOn(toast, 'dismiss');
    toast.success('Dog deleted');
    expect(await screen.findByText('Dog deleted')).toBeInTheDocument();

    screen.getByRole('button', { name: 'go' }).click();
    await screen.findByText('page b');

    // Nothing is stale, so nothing should be dismissed — and in particular
    // `dismiss()` must never be called bare, which clears every toast.
    expect(dismiss).not.toHaveBeenCalledWith();
    expect(dismiss).not.toHaveBeenCalled();
    dismiss.mockRestore();
  });

  it('keeps notices waiting on a choice but clears timed toasts and page-scoped notices', async () => {
    render(<Harness />);
    toast.error('Entry could not be sent', { id: 'sync-failed:m1', duration: Infinity });
    toast.warning('Score conflict', { id: 'conflict:e1', duration: Infinity });
    toast.error('Still offline', { id: 'sync-failed:m1:why', duration: 60_000 });
    toast.warning('Checkout warning', {
      id: `${PAGE_SCOPED_TOAST_ID_PREFIX}waitlist-spot-opened`,
      duration: Infinity,
    });
    toast('Ordinary note', { duration: 60_000 });
    for (const text of [
      'Entry could not be sent',
      'Score conflict',
      'Still offline',
      'Checkout warning',
      'Ordinary note',
    ]) {
      expect(await screen.findByText(text)).toBeInTheDocument();
    }
    await toastsTracked(5);

    const realNow = Date.now;
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 5_000);

    screen.getByRole('button', { name: 'go' }).click();
    await screen.findByText('page b');

    // Outcome, not mechanics: which notices are still on screen once the page
    // has changed. Sonner animates a dismissed toast out on a timer, so wait
    // for the swept ones to leave (generous limit for a loaded machine); the
    // notices waiting on a choice must still be there once the others are gone.
    const gone = { timeout: 5_000 };
    await waitFor(() => expect(screen.queryByText('Ordinary note')).not.toBeInTheDocument(), gone);
    await waitFor(() => expect(screen.queryByText('Still offline')).not.toBeInTheDocument(), gone);
    await waitFor(
      () => expect(screen.queryByText('Checkout warning')).not.toBeInTheDocument(),
      gone
    );
    expect(screen.getByText('Entry could not be sent')).toBeInTheDocument();
    expect(screen.getByText('Score conflict')).toBeInTheDocument();
  });

  it('keeps a toast raised on the initial render', async () => {
    // The dismiss effect also runs on mount; without a first-render guard it
    // would swallow a toast raised by the landing route itself.
    const spy = vi.spyOn(toast, 'dismiss');
    render(<Harness />);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('keeps stale actions during same-screen replace navigation', async () => {
    render(
      <MemoryRouter initialEntries={['/a']}>
        <Routes>
          <Route path="/a" element={<FilterJumper />} />
        </Routes>
        <AppToaster />
        <ToastCount />
      </MemoryRouter>
    );
    toast('Retry this filter');
    expect(await screen.findByText('Retry this filter')).toBeInTheDocument();
    await toastsTracked(1);

    const realNow = Date.now;
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 5_000);
    screen.getByRole('button', { name: 'filter' }).click();

    await waitFor(() => expect(screen.getByText('Retry this filter')).toBeInTheDocument());
  });
});
