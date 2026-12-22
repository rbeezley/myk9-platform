import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import { UpcomingShowsTab } from '../UpcomingShowsTab';

const show = {
  id: 'show-1',
  name: 'Spring Trial',
  date: '2999-05-01',
  location: 'Topeka',
  description: '',
  cancelled: true,
};

describe('club page, cancelled show (MYK9-3356)', () => {
  it('says Cancelled and offers no Enter', async () => {
    const user = userEvent.setup();
    render(
      <UpcomingShowsTab shows={[show]} onViewShowDetails={vi.fn()} onRegisterForShow={vi.fn()} />
    );

    expect(screen.getByText('Cancelled')).toBeInTheDocument();
    expect(screen.queryByText('Entries Open')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Actions for Spring Trial' }));
    expect(await screen.findByText('View Details')).toBeInTheDocument();
    expect(screen.queryByText('Enter')).not.toBeInTheDocument();
  });
});
