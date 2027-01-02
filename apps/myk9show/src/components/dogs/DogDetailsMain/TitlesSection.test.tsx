import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import TitlesSection from './TitlesSection';

vi.mock('@/components/dogs/DogDetails/TitleTracking/TitleProgressSection', () => ({
  default: () => <div>Title progress content</div>,
}));
vi.mock('@/components/dogs/DogDetails/Competitions/Achievements/AchievementsSection', () => ({
  default: ({ addDialogOpen }: { addDialogOpen: boolean }) => (
    <div>Achievements content{addDialogOpen ? ' (adding)' : ''}</div>
  ),
}));
function Harness({ locked = false, isPremium = true }) {
  return <TitlesSection dogId="dog-1" ownerId="owner-1" isPremium={isPremium} locked={locked} />;
}

describe('TitlesSection', () => {
  it('shows title progress and achievements together, and opens the add dialog', async () => {
    render(<Harness />);
    expect(await screen.findByText('Title progress content')).toBeInTheDocument();
    expect(await screen.findByText('Achievements content')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add external achievement' }));
    expect(screen.getByText('Achievements content (adding)')).toBeInTheDocument();
  });

  it('offers no add button to a viewer who cannot write', async () => {
    render(<Harness isPremium={false} />);
    expect(await screen.findByText('Achievements content')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add external/i })).not.toBeInTheDocument();
  });

  it('keeps the locked treatment on title progress', async () => {
    render(<Harness locked />);
    await waitFor(() => expect(screen.getByText(/premium feature/i)).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Title Progress' })).toBeInTheDocument();
  });
});
