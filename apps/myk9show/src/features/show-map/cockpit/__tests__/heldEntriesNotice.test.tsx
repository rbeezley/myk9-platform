import { describe, expect, it, vi, beforeEach } from 'vitest';

import { render, screen } from '@/test/utils/testUtils';

import { HeldEntriesNotice } from '../HeldEntriesNotice';
import type { HeldClassEntry } from '../cockpitClassEntries';

const request = vi.fn();
vi.mock('../useMarkEntryAbsent', () => ({ useMarkEntryAbsent: () => ({ request }) }));

const biscuit: HeldClassEntry = {
  entryId: 'e3',
  armband: '103',
  dogName: 'Biscuit',
  state: 'waiting',
  holdsClassOpen: true,
  markedAbsent: false,
  awaitingApproval: false,
};

function show(held: HeldClassEntry[], props: { canManageShow?: boolean } = {}) {
  return render(
    <HeldEntriesNotice
      showId="show-1"
      classId="class-1"
      className="Container Novice A"
      held={held}
      allHeld={false}
      canManageShow={props.canManageShow ?? true}
    />,
    { initialRoute: '/shows/show-1' }
  );
}

describe('HeldEntriesNotice (MYK9-3732)', () => {
  beforeEach(() => {
    request.mockClear();
  });

  it('says why the class cannot finish, names the dog and links to its number', () => {
    show([biscuit]);
    expect(screen.getByTestId('class-entries-held')).toHaveTextContent(
      '1 entry is waiting for a registration number. The class cannot finish until you add it or mark the dog absent.'
    );
    expect(screen.getByText(/Biscuit/, { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add the number' })).toHaveAttribute(
      'href',
      '/shows/show-1/entries?tab=exceptions&exception=registration-needed'
    );
  });

  it('marks that dog absent', async () => {
    const { user } = show([biscuit]);
    await user.click(screen.getByRole('button', { name: /Mark .*Biscuit.* absent/ }));
    expect(request).toHaveBeenCalledWith(biscuit);
  });

  it('keeps a dog marked absent on the panel and no longer says the class is held open', () => {
    show([{ ...biscuit, holdsClassOpen: false, markedAbsent: true }]);
    expect(screen.getByTestId('class-entries-held')).toHaveTextContent(
      'was marked absent without a registration number.'
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('offers no Mark absent for an entry not yet accepted, or to a non-manager', () => {
    const { unmount } = show([{ ...biscuit, awaitingApproval: true }]);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByTestId('class-entries-held')).not.toHaveTextContent('absent');
    unmount();
    show([biscuit], { canManageShow: false });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says nothing about a pulled dog, which does not hold the class open', () => {
    show([{ ...biscuit, holdsClassOpen: false }]);
    expect(screen.queryByTestId('class-entries-held')).not.toBeInTheDocument();
  });
});
