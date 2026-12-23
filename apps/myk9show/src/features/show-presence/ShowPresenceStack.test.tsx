import { render, screen } from '@/test/utils/testUtils';
import { describe, expect, it, vi } from 'vitest';
import { ShowPresenceStack } from './ShowPresenceStack';

vi.mock('./showPresenceContext', () => ({
  useShowPresenceRoster: () => ({
    viewerId: 'me',
    present: [
      { userId: 'me', name: 'Jordan Ellis', role: 'secretary', location: {} },
      { userId: 'pat', name: 'Pat Donovan', role: 'judge', location: {} },
    ],
  }),
}));

vi.mock('./PresenceStack', () => ({
  PresenceStack: ({ present }: { present: { name: string }[] }) => (
    <div>{present.map(p => p.name).join(', ')}</div>
  ),
}));

describe('ShowPresenceStack', () => {
  it('can leave the viewer out (MYK9-3428)', () => {
    render(<ShowPresenceStack excludeViewer />);
    expect(screen.getByText('Pat Donovan')).toBeInTheDocument();
    expect(screen.queryByText(/Jordan Ellis/)).not.toBeInTheDocument();
  });

  it('shows everyone by default', () => {
    render(<ShowPresenceStack />);
    expect(screen.getByText('Jordan Ellis, Pat Donovan')).toBeInTheDocument();
  });
});
