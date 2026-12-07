import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { SlideOverPanel } from '@/components/panels/SlideOverPanel';
import { ScheduledEmailsSheet } from './ScheduledEmailsSheet';

// The real batch review is a SlideOverPanel opened from inside the settings panel; this stands in
// for it with the same component, so the same Escape handling is exercised.
vi.mock('@/features/lifecycle-emails', () => ({
  ScheduledLifecycleEmailsPanel: () => {
    const [reviewOpen, setReviewOpen] = useState(false);
    return (
      <div>
        <h2>Scheduled emails</h2>
        <button type="button" onClick={() => setReviewOpen(true)}>
          Review emails
        </button>
        <SlideOverPanel open={reviewOpen} onClose={() => setReviewOpen(false)} title="Batch review">
          <p>Unsaved edits</p>
        </SlideOverPanel>
      </div>
    );
  },
}));

function Host() {
  const [open, setOpen] = useState(true);
  return <ScheduledEmailsSheet showId="show-1" open={open} onOpenChange={setOpen} />;
}

describe('ScheduledEmailsSheet Escape', () => {
  it('closes only the batch review first, then the settings panel', async () => {
    const { user } = render(<Host />);
    await user.click(await screen.findByRole('button', { name: 'Review emails' }));
    expect(await screen.findByText('Unsaved edits')).toBeInTheDocument();

    await userEvent.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByText('Unsaved edits')).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Scheduled emails' })).toBeInTheDocument();

    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Scheduled emails' })).not.toBeInTheDocument()
    );
  });
});
