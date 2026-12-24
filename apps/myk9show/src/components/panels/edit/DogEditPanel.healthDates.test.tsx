import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { HealthRecordsTab } from './DogEditPanel.sections';

vi.mock('./useEditPanel', () => ({
  useEditPanel: () => ({
    data: {
      healthRecords: {
        vaccinations: [{ name: 'Rabies', date: '2026-12-25', nextDue: '2027-12-25' }],
        medications: [{ name: 'Carprofen', startDate: '2026-03-01', endDate: '2026-03-10' }],
        allergies: [],
      },
    },
  }),
}));

// MYK9-3500: health record days are calendar dates, not moments in time.
describe('HealthRecordsTab dates', () => {
  const originalTz = process.env.TZ;

  beforeEach(() => {
    process.env.TZ = 'America/Chicago';
  });

  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('shows each record on its own day in a US time zone', () => {
    render(<HealthRecordsTab />);
    expect(screen.getByText('Dec 25, 2026')).toBeInTheDocument();
    expect(screen.getByText('Next due: Dec 25, 2027')).toBeInTheDocument();
    expect(screen.getByText('Started: Mar 1, 2026 - Ended: Mar 10, 2026')).toBeInTheDocument();
  });
});
