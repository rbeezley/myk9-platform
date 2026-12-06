import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect } from 'vitest';
import type { Trial } from '@/components/trials/types/trial.types';
import { ShowTrialsSection } from '../ShowTrialsSection';

function trial(overrides: Partial<Trial>): Trial {
  return {
    id: 't1',
    showId: 'show-1',
    name: 'Saturday',
    trialNumber: '1',
    trialDate: '2026-05-09',
    status: 'scheduled',
    ...overrides,
  } as unknown as Trial;
}

function renderSection(trials: Trial[], trialStats = {}) {
  return render(
    <MemoryRouter>
      <ShowTrialsSection trials={trials} showId="show-1" trialStats={trialStats} />
    </MemoryRouter>
  );
}

describe('ShowTrialsSection', () => {
  it('links each trial to its trial page', () => {
    renderSection([trial({ id: 't1' }), trial({ id: 't2', trialNumber: '2', name: 'Sunday' })]);
    const links = screen.getAllByRole('link');
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '/shows/show-1/trials/t1',
      '/shows/show-1/trials/t2',
    ]);
  });

  it('carries the facts only the retired Trials tab showed', () => {
    renderSection([trial({ id: 't1', trialType: 'Scent Work', plannedStartTime: '8:00 AM' })], {
      t1: { classCount: 4, entryCount: 12, completedClasses: 2, hasStarted: true },
    });
    const row = screen.getByRole('link');
    expect(within(row).getByText(/Starts 8:00 AM/)).toBeInTheDocument();
    expect(within(row).getByText(/4 classes/)).toBeInTheDocument();
    expect(within(row).getByText(/12 entries/)).toBeInTheDocument();
    expect(within(row).getByText(/2\/4 scored/)).toBeInTheDocument();
    expect(within(row).getByText('In progress')).toBeInTheDocument();
  });

  it('says entries are unavailable instead of a false zero when the count is unknown', () => {
    renderSection([trial({ id: 't1' })], {
      t1: { classCount: 1, entryCount: null, completedClasses: 0 },
    });
    const text = screen.getByRole('link').textContent ?? '';
    expect(text).toMatch(/entries unavailable/);
    expect(text).not.toMatch(/0 entries/);
  });

  it('says so when the show has no trials', () => {
    renderSection([]);
    expect(screen.getByText('No trials have been created for this show yet.')).toBeInTheDocument();
  });
});
