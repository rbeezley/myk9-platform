import { render, screen } from '@/test/utils/testUtils';
import { ClosedShowEntryProvider } from '@/components/entries/management/ClosedShowEntryContext';
import { findOpenWaitlistSpots, toSpotClass } from '@/features/waiting-for-you';
import { WaitlistTable } from '../WaitlistTable';
import { SpotOpenNotice } from '../SpotOpenNotice';
import { toSpotEntry } from '../spotEntry';
import type { WaitlistEntry, ClassWithWaitlistCount } from '../types';

const entry = (id: string, position: number, name: string): WaitlistEntry => ({
  id,
  class_id: 'c1',
  dog_id: `d-${id}`,
  exhibitor_id: 'ex1',
  handler_id: null,
  joined_via: null,
  position,
  status: 'waiting',
  offered_at: null,
  offer_expires_at: null,
  created_at: `2026-03-01T1${position}:00:00Z`,
  updated_at: `2026-03-01T1${position}:00:00Z`,
  dog: { id: `d-${id}`, name, call_name: name },
  class: { id: 'c1', name: 'Novice Agility', class_number: '1', max_entries: 5 },
});
const entries = [entry('w1', 1, 'Rex'), entry('w2', 2, 'Bella')];
const cls: ClassWithWaitlistCount = {
  id: 'c1',
  name: 'Novice Agility',
  class_number: '1',
  max_entries: 5,
  trial_id: 't1',
  trial: { id: 't1', name: 'Trial 1', date: '2026-04-01' },
  accepted_count: 3,
  waitlist_count: 2,
};
const spot = findOpenWaitlistSpots({
  classes: [toSpotClass(cls)],
  waitlist: entries.map(toSpotEntry),
  trialSpotsLeft: null,
  judgeDays: [
    {
      judgeId: 'j1',
      judgeName: 'Pat',
      showDate: '2026-04-06',
      capacity: 10,
      confirmedCount: 8,
      waitlistCount: 2,
      mailInReserved: 0,
      availableSpots: 2,
      classIds: ['c1'],
      classNames: ['Novice Agility'],
    },
  ],
}).classes[0];

function renderTable(isShowClosed: boolean) {
  render(
    <ClosedShowEntryProvider isShowClosed={isShowClosed}>
      <WaitlistTable
        entries={entries}
        selectedClass={cls}
        isLoading={false}
        searchActive={false}
        onSetActionDialog={vi.fn()}
        spot={spot}
        autoOffer={false}
        nextEntry={entries[0]!}
      />
    </ClosedShowEntryProvider>
  );
  return screen.getByRole('button', { name: 'Offer spot to Bella' });
}

describe('waitlist Offer on a closed show (MYK9-2622)', () => {
  it('is disabled with the reopen reason', () => {
    const offer = renderTable(true);
    expect(offer).toBeDisabled();
    expect(screen.getAllByText('Reopen the show to accept entries.').length).toBeGreaterThan(0);
  });

  it('is enabled on an open show', () => {
    expect(renderTable(false)).toBeEnabled();
  });

  it('disables the notice button and says why on a closed show', () => {
    if (!spot) throw new Error('fixture has no spot');
    render(
      <ClosedShowEntryProvider isShowClosed>
        <SpotOpenNotice
          spot={spot}
          nextEntry={entries[0]!}
          autoOffer={false}
          offline={false}
          onOffer={vi.fn()}
        />
      </ClosedShowEntryProvider>
    );
    expect(screen.getByRole('button', { name: /offer spot to/i })).toBeDisabled();
    expect(screen.getByText('Reopen the show to accept entries.')).toBeInTheDocument();
  });
});
