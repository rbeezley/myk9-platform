/**
 * MYK9-3659: Edit Trial and Edit Class are each one scrolling page with a list that jumps to a
 * section, so nothing is hidden behind a tab.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { TrialEditPanel } from '../TrialEditPanel';
import { ClassEditPanel } from '../ClassEditPanel';
import type { Trial } from '@/components/trials/types/trial.types';
import { currentSectionName, sectionButton, sectionNames } from './sectionNav';

vi.mock('@/store/showStore', () => ({
  useShowStore: (select?: (state: { shows: never[] }) => unknown) =>
    select ? select({ shows: [] }) : { shows: [] },
}));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { from: vi.fn() } }));

const trial = {
  name: 'Saturday AM',
  trialDate: '2026-05-02',
  trialNumber: '1',
  status: 'Upcoming' as Trial['status'],
  plannedStartTime: '09:00 AM',
  eventNumber: '1',
  order: '1',
};

describe('Edit Trial as one page', () => {
  it('shows every section at once and marks the one jumped to', async () => {
    const { user } = render(
      <TrialEditPanel
        open
        onClose={vi.fn()}
        trialId="t1"
        trialName="Sat"
        initialTrialData={trial}
      />
    );
    expect(await screen.findByLabelText(/Trial Name/)).toBeInTheDocument();
    expect(screen.getByLabelText('Actual Start')).toBeInTheDocument();
    expect(screen.getByLabelText('Image URL')).toBeInTheDocument();
    expect(sectionNames()).toEqual(['Basic Info', 'Scheduling', 'Entry limit', 'Advanced']);

    await user.click(sectionButton('Advanced'));
    expect(currentSectionName()).toBe('Advanced');
  });
});

describe('Edit Class as one page', () => {
  it('jumps to the invalid entry fee on a failed Save', async () => {
    const onSave = vi.fn();
    const { user } = render(
      <ClassEditPanel
        open
        onClose={vi.fn()}
        classId="cls-1"
        className="Container Novice"
        onSave={onSave}
        initialClassData={{
          id: 'cls-1',
          element: 'Container',
          level: 'Novice',
          judgeId: '',
          status: 'Upcoming',
          maxEntries: null,
          allowsWaitlist: null,
          entryFee: -5,
        }}
      />
    );
    expect(await screen.findByLabelText(/Entry limit/)).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(sectionNames()).toEqual(['Class details', 'Entries and fee']);
    await user.click(screen.getByRole('combobox', { name: /status/i }));
    await user.click(await screen.findByRole('option', { name: 'Completed' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(currentSectionName()).toBe('Entries and fee'));
    await waitFor(() => expect(document.activeElement).toHaveAttribute('id', 'classEntryFee'));
    expect(onSave).not.toHaveBeenCalled();
  });
});
