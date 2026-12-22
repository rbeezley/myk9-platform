import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { render } from '@/test/utils/testUtils';
import TitlesSection from './TitlesSection';
import type { TitlesView } from './dogDetailsSections';

vi.mock('@/components/dogs/DogDetails/TitleTracking/TitleProgressSection', () => ({
  default: () => <div>Title progress content</div>,
}));
vi.mock('@/components/dogs/DogDetails/Competitions/Achievements/AchievementsSection', () => ({
  default: ({ addDialogOpen }: { addDialogOpen: boolean }) => (
    <div>Achievements content{addDialogOpen ? ' (adding)' : ''}</div>
  ),
}));
vi.mock('@/components/dogs/DogDetails/Statistics/PerformanceStatisticsSection', () => ({
  default: () => <div>Statistics content</div>,
}));

function Harness({
  initial = 'progress',
  locked = false,
  isPremium = true,
}: {
  initial?: TitlesView;
  locked?: boolean;
  isPremium?: boolean;
}) {
  const [view, setView] = useState<TitlesView>(initial);
  return (
    <TitlesSection
      dogId="dog-1"
      ownerId="owner-1"
      view={view}
      onViewChange={setView}
      isPremium={isPremium}
      locked={locked}
    />
  );
}

describe('TitlesSection', () => {
  it('shows title progress and achievements together, and opens the add dialog', async () => {
    render(<Harness />);
    expect(await screen.findByText('Title progress content')).toBeInTheDocument();
    expect(await screen.findByText('Achievements content')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add external achievement' }));
    expect(screen.getByText('Achievements content (adding)')).toBeInTheDocument();
  });

  it('switches to statistics and back, keeping focus on the switch', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Statistics' }));
    expect(await screen.findByText('Statistics content')).toBeInTheDocument();
    expect(screen.queryByText('Achievements content')).not.toBeInTheDocument();

    const back = screen.getByRole('button', { name: 'Back to titles' });
    expect(back).toHaveFocus();
    fireEvent.click(back);
    expect(await screen.findByText('Title progress content')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Statistics' })).toHaveFocus();
  });

  it('offers no add button to a viewer who cannot write', async () => {
    render(<Harness isPremium={false} />);
    expect(await screen.findByText('Achievements content')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add external/i })).not.toBeInTheDocument();
  });

  it.each([
    ['progress', 'Title Progress'],
    ['statistics', 'Statistics'],
  ] as const)('keeps the locked treatment on %s', async (initial, heading) => {
    render(<Harness initial={initial} locked />);
    await waitFor(() => expect(screen.getByText(/premium feature/i)).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
  });
});
