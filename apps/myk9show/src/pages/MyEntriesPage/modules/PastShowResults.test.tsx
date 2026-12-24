import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@/test/utils/testUtils';
import type { ResultCardModel } from '@/features/result-card';
import { PastShowResults } from './PastShowResults';
import type { ShowResults } from './showResults';

const revealModel = { releaseKey: 'k1' } as unknown as ResultCardModel;

function model(over: Partial<ShowResults> = {}): ShowResults {
  return {
    showId: 'show-1',
    showName: 'Heartland Scent Work Classic',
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
            resultStatus: 'qualified',
            state: { kind: 'result', text: 'Qualified, 0:52.40, 2nd of 14', official: true },
          },
          {
            key: 'r2',
            className: 'Interior Novice A',
            when: 'Sat, Oct 24',
            resultStatus: null,
            state: { kind: 'result', text: 'Did not qualify', official: false },
          },
          {
            key: 'r3',
            className: 'Exterior Novice A',
            when: 'Sun, Oct 25',
            resultStatus: null,
            state: { kind: 'not-posted' },
          },
          {
            key: 'r4',
            className: 'Buried Novice A',
            when: 'Sun, Oct 25',
            resultStatus: null,
            state: { kind: 'unseen', model: revealModel },
          },
        ],
      },
    ],
    ...over,
  };
}

describe('PastShowResults (MYK9-3433 step 6)', () => {
  it('shows each class with its result and tag, and links the dog record and the whole show', () => {
    render(
      <PastShowResults
        results={model()}
        onResultRevealClick={vi.fn()}
        refunds={{}}
        classRefunds={{}}
      />
    );
    const section = screen.getByTestId('past-show-results');
    const rows = within(section).getAllByTestId('past-result-row');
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
    render(
      <PastShowResults
        results={model()}
        onResultRevealClick={onReveal}
        refunds={{}}
        classRefunds={{}}
      />
    );
    const rows = screen.getAllByTestId('past-result-row');
    expect(rows[3]).not.toHaveTextContent(/Qualified|Official/);
    await userEvent.click(
      within(rows[3]).getByRole('button', { name: 'New result: Buried Novice A' })
    );
    expect(onReveal).toHaveBeenCalledWith(revealModel);
  });

  it('drops the preliminary note when every result is official', () => {
    render(
      <PastShowResults
        results={model({ hasPreliminary: false })}
        onResultRevealClick={vi.fn()}
        refunds={{}}
        classRefunds={{}}
      />
    );
    expect(screen.queryByText(/Placements can still change/)).not.toBeInTheDocument();
  });

  it('offers an opened result card again, lists a class that did not run, and keeps refunds', async () => {
    const onReveal = vi.fn();
    const base = model();
    const results: ShowResults = {
      ...base,
      dogs: [
        {
          ...base.dogs[0]!,
          rows: [
            {
              key: 'r1',
              className: 'Container Novice A',
              when: '',
              resultStatus: 'qualified',
              state: { kind: 'result', text: 'Qualified', official: true, model: revealModel },
            },
            {
              key: 'r5',
              className: 'Handler Discrimination',
              when: '',
              resultStatus: null,
              state: { kind: 'not-run', text: 'withdrawn' },
            },
          ],
        },
      ],
    };
    render(
      <PastShowResults
        results={results}
        onResultRevealClick={onReveal}
        refunds={{ 'dog-hazel': { kind: 'full', amountCents: 2500, date: null } }}
        classRefunds={{ r5: { kind: 'full', amountCents: 2500, date: null } }}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Result card: Container Novice A' }));
    expect(onReveal).toHaveBeenCalledWith(revealModel);
    const rows = screen.getAllByTestId('past-result-row');
    expect(rows[1]).toHaveTextContent('Handler Discrimination');
    expect(rows[1]).toHaveTextContent('withdrawn');
    expect(rows[1]).toHaveTextContent('Refunded');
    expect(screen.getAllByText(/^Refunded/)).toHaveLength(2);
  });

  it('shows the faults beside a result, as the class row did', () => {
    const base = model();
    const hazel = base.dogs[0]!;
    render(
      <PastShowResults
        results={{
          ...base,
          dogs: [
            {
              ...hazel,
              rows: [
                { ...hazel.rows[1]!, faults: 2 },
                { ...hazel.rows[0]!, faults: 1 },
              ],
            },
          ],
        }}
        onResultRevealClick={vi.fn()}
        refunds={{}}
        classRefunds={{}}
      />
    );
    const rows = screen.getAllByTestId('past-result-row');
    expect(rows[0]).toHaveTextContent('Did not qualifyPreliminary2 faults');
    expect(rows[1]).toHaveTextContent('1 fault');
  });
});
