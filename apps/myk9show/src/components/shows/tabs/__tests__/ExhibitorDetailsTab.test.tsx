import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { ExhibitorDetailsTab } from '../ExhibitorDetailsTab';

vi.mock('../ShowOverviewTab', () => ({
  ShowOverviewTab: ({ omitClassesSummary }: { omitClassesSummary?: boolean }) => (
    <div data-testid="overview" data-omit-summary={String(omitClassesSummary)} />
  ),
}));
vi.mock('../ShowTrialsSection', () => ({
  ShowTrialsSection: () => <section id="trials" data-testid="trials" />,
}));
vi.mock('../ClassesTab', () => ({
  ClassesTab: ({ hideRing }: { hideRing: boolean }) => (
    <div data-testid="classes" data-hide-ring={String(hideRing)} />
  ),
}));

function renderDetails(trials: Trial[], initialEntry = '/shows/show-1?tab=details') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ExhibitorDetailsTab
        show={{ id: 'show-1', name: 'Show' } as Show}
        isAuthenticated
        judges={[]}
        classes={[]}
        trials={trials}
        trialStats={{}}
        hasUserEntries={false}
      />
    </MemoryRouter>
  );
}

describe('ExhibitorDetailsTab', () => {
  it('holds the overview, the trials and the classes in one page', () => {
    renderDetails([]);
    expect(screen.getByTestId('overview')).toHaveAttribute('data-omit-summary', 'true');
    expect(screen.getByTestId('trials')).toBeInTheDocument();
    expect(screen.getByTestId('classes')).toBeInTheDocument();
    expect(document.getElementById('classes')).not.toBeNull();
  });

  it('hides the ring column when a scent-work trial is present', () => {
    renderDetails([{ id: 't1', trialType: 'Scent Work' } as unknown as Trial]);
    expect(screen.getByTestId('classes')).toHaveAttribute('data-hide-ring', 'true');
  });

  it('keeps the ring column for other trial types', () => {
    renderDetails([{ id: 't1', trialType: 'Agility' } as unknown as Trial]);
    expect(screen.getByTestId('classes')).toHaveAttribute('data-hide-ring', 'false');
  });

  it('scrolls to the Classes section when the link carries #classes', () => {
    const scrollIntoView = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
    renderDetails([], '/shows/show-1?tab=details#classes');
    expect(scrollIntoView).toHaveBeenCalled();
  });
});
