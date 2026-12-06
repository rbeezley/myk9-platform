/**
 * The class score table that Show Desk's finished class renders (every cockpit test mocks it, so
 * its own values are pinned here): each dog's place (MYK9-1230) and where its Fix link goes
 * (MYK9-1031 part 1). Values only: where a column sits is the layout's business.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';

import { render, screen, within } from '@/test/utils/testUtils';
import type { ResultsClassRow, ResultsEntryRow } from './buildResultsClassRows';
import { ClassResultsTable } from './ClassResultsTable';

const scope = vi.hoisted(() => ({
  value: { status: 'resolved', canOperate: true } as { status: string; canOperate?: boolean },
}));
vi.mock('@/hooks/useShowManageScope', () => ({ useShowManageScope: () => scope.value }));

const dog = (n: number, fields: Partial<ResultsEntryRow> = {}): ResultsEntryRow => ({
  entryId: `e-${n}`,
  armband: String(100 + n),
  dogName: `Dog ${n}`,
  handlerName: `Handler ${n}`,
  placement: null,
  resultLabel: 'Q',
  qualified: true,
  timeLabel: '0:31.00',
  elementTimeLabel: '',
  faults: 0,
  scored: true,
  pointsEarned: null,
  timeSeconds: 31,
  placementTie: null,
  placementTiebreak: null,
  ...fields,
});

const classRow = (id: string, entries: ResultsEntryRow[]) =>
  fromPartial<ResultsClassRow>({ id, entries, tieEntries: entries });

beforeEach(() => {
  scope.value = { status: 'resolved', canOperate: true };
});

describe('ClassResultsTable placement (MYK9-1230)', () => {
  it.each(['class-vehicles', 'class-containers'])(
    'shows each dog its own place in %s, and a dash for a dog that did not place',
    id => {
      render(
        <ClassResultsTable
          showId="show-1"
          row={classRow(id, [
            dog(1, { placement: 2 }),
            dog(2, { placement: 1 }),
            dog(3, { resultLabel: 'NQ', qualified: false, timeLabel: '', faults: null }),
          ])}
        />
      );

      const rowOf = (name: string) =>
        screen.getByRole('link', { name: `Fix score for ${name}` }).closest('tr')!;
      const cellsOf = (name: string) =>
        within(rowOf(name))
          .getAllByRole('cell')
          .map(cell => cell.textContent);
      expect(cellsOf('Dog 1')[0]).toBe('2');
      expect(cellsOf('Dog 2')[0]).toBe('1');
      expect(cellsOf('Dog 3')[0]).toBe('—');
      expect(rowOf('Dog 3')).toHaveTextContent('NQ');
    }
  );

  it('says no dogs are expected when the class has none', () => {
    render(<ClassResultsTable showId="show-1" row={classRow('c1', [])} />);
    expect(screen.getByText('No dogs are expected to run in this class.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Fix score/ })).toBeNull();
  });
});

describe('ClassResultsTable Fix link', () => {
  const row = classRow('class-1', [dog(1, { placement: 1 })]);
  const fix = () => screen.getByRole('link', { name: 'Fix score for Dog 1' });

  it('sends an operator to Score from paper on that entry, coming back to the desk', () => {
    render(<ClassResultsTable showId="show-1" row={row} returnTo="/shows/show-1?focus=class-1" />);

    expect(fix().getAttribute('href')).toBe(
      '/scoring/classes/class-1/entries?entryId=e-1&returnTo=' +
        encodeURIComponent('/shows/show-1?focus=class-1')
    );
  });

  it('sends an operator to Score from paper with no return address when none is given', () => {
    render(<ClassResultsTable showId="show-1" row={row} />);
    expect(fix().getAttribute('href')).toBe('/scoring/classes/class-1/entries?entryId=e-1');
  });

  it('keeps the ringside correction for a manager known not to operate the show', () => {
    scope.value = { status: 'resolved', canOperate: false };
    render(<ClassResultsTable showId="show-1" row={row} returnTo="/shows/show-1?focus=class-1" />);

    expect(fix()).toHaveAttribute('href', '/at-show/show-1/class/class-1/score/e-1');
  });

  it('keeps the operator link while the scope is still resolving', () => {
    scope.value = { status: 'loading' };
    render(<ClassResultsTable showId="show-1" row={row} />);

    expect(fix().getAttribute('href')).toBe('/scoring/classes/class-1/entries?entryId=e-1');
  });
});

const tiedRow = (id: string, entries: ResultsEntryRow[]) =>
  fromPartial<ResultsClassRow>({ id, entries, tieEntries: entries });

describe('ClassResultsTable unresolved ribbon tie (MYK9-2803)', () => {
  it('shows tied dogs as tied for 1st until the flip is recorded', () => {
    render(
      <ClassResultsTable
        showId="show-1"
        row={tiedRow('class-tie', [
          dog(1, { placement: 1, placementTie: 'unresolved' }),
          dog(2, { placement: 2, placementTie: 'unresolved' }),
        ])}
      />
    );
    expect(screen.getAllByText('Tied for 1st · coin flip needed')).toHaveLength(2);
  });

  it('ranks the tie from the whole class, so a dog pulled after it ran still counts', () => {
    const pulled = dog(3, { placement: 1, placementTie: 'unresolved' });
    const shown = [
      dog(1, { placement: 2, placementTie: 'unresolved' }),
      dog(2, { placement: 3, placementTie: 'unresolved' }),
    ];
    render(
      <ClassResultsTable
        showId="show-1"
        row={fromPartial<ResultsClassRow>({
          id: 'class-pulled',
          entries: shown,
          tieEntries: [pulled, ...shown],
        })}
      />
    );
    expect(screen.getAllByText('Tied for 1st · coin flip needed')).toHaveLength(2);
  });

  it('shows the decided places once the flip is recorded', () => {
    render(
      <ClassResultsTable
        showId="show-1"
        row={tiedRow('class-flip', [
          dog(1, { placement: 1, placementTiebreak: 1 }),
          dog(2, { placement: 2, placementTiebreak: 2 }),
        ])}
      />
    );
    expect(screen.queryByText(/coin flip needed/)).toBeNull();
  });
});
