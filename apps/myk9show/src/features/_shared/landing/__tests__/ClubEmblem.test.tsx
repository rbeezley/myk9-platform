import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { ClubEmblem, clubInitials } from '../ClubEmblem';

describe('ClubEmblem', () => {
  it('takes up to three initials, skipping "Club" and small words', () => {
    expect(clubInitials('Heartland Scent Work Club')).toBe('HSW');
    expect(clubInitials('Dog Training Club of Tulsa')).toBe('DTT');
  });

  it('shows the logo when the club has one', () => {
    render(<ClubEmblem logoUrl="/logo.png" clubName="Heartland Club" />);
    expect(screen.getByRole('img', { name: 'Heartland Club logo' })).toBeInTheDocument();
  });

  it('falls back to initials without a logo, or when the logo fails to load', () => {
    const { rerender } = render(<ClubEmblem logoUrl={null} clubName="Heartland Club" />);
    expect(screen.getByTestId('club-emblem')).toHaveTextContent('H');

    rerender(<ClubEmblem logoUrl="/broken.png" clubName="Heartland Club" />);
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByTestId('club-emblem')).toBeInTheDocument();
  });
});
