import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';

const profiles = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock('@/hooks/queries/useClubVenueProfiles', () => ({
  useClubVenueProfiles: () => ({ data: profiles.value }),
}));

import { ClubVenueDetailsRow } from '../ClubVenueDetailsRow';

describe('ClubVenueDetailsRow', () => {
  it.each([
    [[], 'No venues saved yet.'],
    [[{}], '1 venue saved.'],
    [[{}, {}], '2 venues saved.'],
  ])('counts the saved venues', (value, text) => {
    profiles.value = value;
    render(<ClubVenueDetailsRow clubId="club-1" onOpen={vi.fn()} />);
    expect(screen.getByText(new RegExp(text))).toBeInTheDocument();
  });

  it('gives no count before the read answers, and opens on request', async () => {
    profiles.value = undefined;
    const onOpen = vi.fn();
    render(<ClubVenueDetailsRow clubId="club-1" onOpen={onOpen} />);
    expect(screen.queryByText(/saved/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open venue details' }));
    expect(onOpen).toHaveBeenCalled();
  });
});
