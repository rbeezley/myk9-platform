import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import { SecretaryCockpit } from './SecretaryCockpit';
import type { SecretaryCockpitClass, SecretaryCockpitSnapshot } from './secretaryCockpitTypes';

const classOf = (id: string, name: string, classOrder: number): SecretaryCockpitClass => ({
  id,
  trialId: 'trial-1',
  name,
  classOrder,
  lifecycle: 'not-started',
  entryCount: 4,
  scoredCount: 0,
  actions: [],
  paperwork: [],
  entryRows: [],
  attention: [],
});

const snapshot: SecretaryCockpitSnapshot = {
  showId: 'show-1',
  timeZone: 'America/Chicago',
  registryId: 'AKC',
  now: new Date('2026-07-20T14:00:00.000Z'),
  printTrackingInUse: true,
  checklistInUse: true,
  trials: [
    { id: 'trial-1', date: '2026-07-20', number: '1', order: 0 },
    { id: 'trial-2', date: '2026-07-21', number: '2', order: 1 },
  ],
  classes: [
    classOf('class-1', 'Container Novice', 0),
    classOf('class-2', 'Handler Discrimination Advanced', 1),
    { ...classOf('class-3', 'Interior Excellent', 0), trialId: 'trial-2' },
  ],
};

const rowNames = () =>
  [...document.querySelectorAll('[aria-pressed]')].map(row => row.textContent ?? '');

const renderAt = (search: string) =>
  render(<SecretaryCockpit snapshot={snapshot} canManageShow onCommand={vi.fn()} />, {
    initialRoute: `/shows/show-1${search}`,
  });

describe('SecretaryCockpit Finish class set (MYK9-2693)', () => {
  it('lists only the classes a Finish line counted, opening each one\'s day, and says so', () => {
    renderAt('?class=class-1,class-3');

    expect(screen.getByTestId('finish-class-set-notice')).toHaveTextContent(
      'Showing the 2 classes from the Finish list.'
    );
    expect(rowNames()).toEqual([
      expect.stringContaining('Container Novice'),
      expect.stringContaining('Interior Excellent'),
    ]);
  });

  it('"Show all classes" clears the set', () => {
    renderAt('?class=class-1');

    expect(screen.getByTestId('finish-class-set-notice')).toHaveTextContent(
      'Showing the class from the Finish list.'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show all classes' }));

    expect(screen.queryByTestId('finish-class-set-notice')).not.toBeInTheDocument();
    expect(rowNames().some(name => name.includes('Handler Discrimination Advanced'))).toBe(true);
  });
});
