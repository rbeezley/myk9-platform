import { describe, it, expect } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ClassCard } from './ClassCard';
import { classStatusText } from './classesTabColumns';

const classInfo = {
  id: 'c1',
  element: 'Container',
  level: 'Novice',
  section: 'A',
  judgeName: 'Pat Donovan',
  time: '9:00 AM',
  ring: 0,
  status: 'Upcoming' as const,
  entryCount: 2,
  trialTimezone: 'America/Chicago',
};

describe('ClassCard past trial day (MYK9-3464)', () => {
  it('says Awaiting results, not the stored status, once the day has passed', () => {
    render(<ClassCard classInfo={{ ...classInfo, trialDate: '2020-01-01' }} />);
    expect(screen.getByText('Awaiting results')).toBeInTheDocument();
    expect(screen.queryByText(/upcoming|not started/i)).not.toBeInTheDocument();
  });

  it('keeps the stored status for a day still ahead', () => {
    render(<ClassCard classInfo={{ ...classInfo, trialDate: '2099-01-01' }} />);
    expect(screen.queryByText('Awaiting results')).not.toBeInTheDocument();
    expect(screen.getByText('Not started')).toBeInTheDocument();
  });

  it('gives the table and the CSV export the same words', () => {
    const cls = { ...classInfo, name: 'Container', trialId: 't1', userHasEntry: false };
    expect(classStatusText({ ...cls, trialDate: '2020-01-01' })).toBe('Awaiting results');
  });
});
