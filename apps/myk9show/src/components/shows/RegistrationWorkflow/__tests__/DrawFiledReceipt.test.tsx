import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { DrawFiledReceipt } from '../DrawFiledReceipt';

vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({
    dogs: [{ id: 'd1', name: 'Biscuit Registered', callName: 'Biscuit' }],
  }),
}));
vi.mock('@/hooks/useClassStoreCompat', () => ({
  useClassStoreCompat: () => ({
    classes: [{ id: 'c1', className: 'Novice Interior', trialId: 't1' }],
  }),
}));
vi.mock('@/store/trialStore', () => ({
  useTrialStore: (select: (state: unknown) => unknown) =>
    select({ trials: [{ id: 't1', name: 'Saturday Trial' }] }),
}));

describe('DrawFiledReceipt (MYK9-3408)', () => {
  it('lists what went into the draw and links to the Waitlist tab', () => {
    render(<DrawFiledReceipt showId="s1" filed={[{ dogId: 'd1', classId: 'c1' }]} />);

    expect(
      screen.getByRole('heading', { name: 'Mailed entry is in the draw' })
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Nothing was recorded as paid.');
    expect(screen.getByText('Biscuit')).toBeInTheDocument();
    expect(screen.getByText('Saturday Trial · Novice Interior')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View requests on the Waitlist tab' })).toHaveAttribute(
      'href',
      '/shows/s1/entries?tab=waitlist'
    );
  });
});
