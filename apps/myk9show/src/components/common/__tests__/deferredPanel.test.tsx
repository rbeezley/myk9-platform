import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import { deferredPanel } from '../deferredPanel';

function Panel({ label }: { label: string }) {
  return <p>{label}</p>;
}

describe('deferredPanel', () => {
  it('loads once the page is idle, without anyone asking', async () => {
    const load = vi.fn(async () => Panel);
    const Deferred = deferredPanel('Panel', load);

    render(<Deferred requested={false} onDismiss={vi.fn()} label="mounted closed" />);

    expect(await screen.findByText('mounted closed')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('says so when a requested panel cannot load, and loads it on Try Again', async () => {
    let works = false;
    const Deferred = deferredPanel('Panel', async () => {
      if (!works) throw new Error('chunk missing');
      return Panel;
    });
    const onDismiss = vi.fn();

    render(<Deferred requested onDismiss={onDismiss} label="here now" />);

    expect(await screen.findByText('Panel did not open', {}, { timeout: 4000 })).toBeVisible();
    works = true;
    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await screen.findByText('here now')).toBeInTheDocument();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('stays quiet when an idle load fails and nobody asked', async () => {
    const load = vi.fn(async (): Promise<typeof Panel> => {
      throw new Error('chunk missing');
    });
    const Deferred = deferredPanel('Panel', load);

    render(<Deferred requested={false} onDismiss={vi.fn()} label="never" />);

    // Three attempts: the first and importWithRetry's two.
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(3), { timeout: 4000 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
