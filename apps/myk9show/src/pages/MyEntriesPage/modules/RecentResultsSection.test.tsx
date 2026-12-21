import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@/test/utils/testUtils';
import type { ResultCardModel } from '@/features/result-card';
import { RecentResultsSection } from './RecentResultsSection';
import type { RecentResultsModel } from './recentResults';

const revealModel = { releaseKey: 'k1' } as unknown as ResultCardModel;

function model(over: Partial<RecentResultsModel> = {}): RecentResultsModel {
  return {
    showId: 'show-1',
    showName: 'Heartland Scent Work Classic',
    dateRange: 'Oct 24-25',
    hasPreliminary: true,
    dogs: [
      {
        dogId: 'dog-hazel',
        dogName: 'Hazel',
        rows: [
          {
            key: 'r1',
            className: 'Container Novice A',
            when: 'Sat, Oct 24',
            state: { kind: 'result', text: 'Qualified, 0:52.40, 2nd of 14', official: true },
          },
          {
            key: 'r2',
            className: 'Interior Novice A',
            when: 'Sat, Oct 24',
            state: { kind: 'result', text: 'Did not qualify', official: false },
          },
          {
            key: 'r3',
            className: 'Exterior Novice A',
            when: 'Sun, Oct 25',
            state: { kind: 'not-posted' },
          },
          {
            key: 'r4',
            className: 'Buried Novice A',
            when: 'Sun, Oct 25',
            state: { kind: 'unseen', model: revealModel },
          },
        ],
      },
    ],
    ...over,
  };
}

describe('RecentResultsSection (MYK9-3294 phase 6)', () => {
  it('renders nothing without a recent show', () => {
    render(<RecentResultsSection model={null} onResultRevealClick={vi.fn()} />);
    expect(screen.queryByTestId('recent-results')).not.toBeInTheDocument();
  });

  it('shows each class with its result and tag, and links the dog record and the whole show', () => {
    render(<RecentResultsSection model={model()} onResultRevealClick={vi.fn()} />);
    const section = screen.getByRole('region', { name: 'Results' });
    expect(
      within(section).getByText('Heartland Scent Work Classic · Oct 24-25')
    ).toBeInTheDocument();
    const rows = within(section).getAllByTestId('recent-result-row');
    expect(rows[0]).toHaveTextContent(
      'Container Novice ASat, Oct 24Qualified, 0:52.40, 2nd of 14Official'
    );
    expect(rows[1]).toHaveTextContent('Did not qualifyPreliminary');
    expect(rows[2]).toHaveTextContent('Not posted yet');
    expect(within(section).getByText(/Placements can still change/)).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: 'Hazel’s record' })).toHaveAttribute(
      'href',
      '/dogs/dog-hazel'
    );
    expect(
      within(section).getByRole('link', { name: 'All results for this show in Ringside' })
    ).toHaveAttribute('href', '/at-show/show-1');
  });

  it('keeps an unopened result behind New result, which opens the reveal', async () => {
    const onReveal = vi.fn();
    render(<RecentResultsSection model={model()} onResultRevealClick={onReveal} />);
    const rows = screen.getAllByTestId('recent-result-row');
    expect(rows[3]).not.toHaveTextContent(/Qualified|Official/);
    await userEvent.click(
      within(rows[3]).getByRole('button', { name: 'New result: Buried Novice A' })
    );
    expect(onReveal).toHaveBeenCalledWith(revealModel);
  });

  it('drops the preliminary note when every result is official', () => {
    render(
      <RecentResultsSection
        model={model({ hasPreliminary: false })}
        onResultRevealClick={vi.fn()}
      />
    );
    expect(screen.queryByText(/Placements can still change/)).not.toBeInTheDocument();
  });
});
