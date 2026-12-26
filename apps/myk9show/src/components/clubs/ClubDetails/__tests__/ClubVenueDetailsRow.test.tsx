import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';

const network = vi.hoisted(() => ({ online: true }));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => network.online }));

import { ClubVenueDetailsRow } from '../ClubVenueDetailsRow';

describe('ClubVenueDetailsRow', () => {
  it('opens on request', async () => {
    network.online = true;
    const onOpen = vi.fn();
    render(<ClubVenueDetailsRow onOpen={onOpen} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open venue details' }));
    expect(onOpen).toHaveBeenCalled();
  });

  it('is disabled offline and says why', () => {
    network.online = false;
    render(<ClubVenueDetailsRow onOpen={vi.fn()} />);
    expect(screen.getByText(/Connect to the internet to open them\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open venue details' })).toBeDisabled();
  });
});
