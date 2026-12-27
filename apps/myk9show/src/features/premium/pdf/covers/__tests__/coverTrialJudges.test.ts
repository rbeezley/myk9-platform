import { describe, expect, it } from 'vitest';
import { coverAllTrialsJudges, coverTrialJudges } from '../coverFacts';
import type { CoverContext } from '../coverContext';

type Trial = CoverContext['data']['trials'][number];

const cls = (element: string) => ({ element, level: 'Excellent', section: null });
const trial = (judges: Array<{ name: string; classes: string[] }>, elements = ['Buried']) =>
  ({ classes: elements.map(cls), judges }) as unknown as Trial;
const all = (...trials: Trial[]) =>
  coverAllTrialsJudges({ data: { trials } } as unknown as Pick<CoverContext, 'data'>);

const pat = (...classes: string[]) => ({ name: 'Pat Donovan', classes });

describe('cover judge lines (MYK9-3644)', () => {
  it('says some are to be announced when a class has no judge', () => {
    expect(coverTrialJudges(trial([pat('Interior Excellent')], ['Interior', 'Buried']))).toBe(
      'Pat Donovan, some to be announced'
    );
  });

  it('says the judge is to be announced for a trial with none', () => {
    expect(coverTrialJudges(trial([]))).toBe('Judge to be announced');
  });

  it('names the judges alone when every class has one, or a judge takes every class', () => {
    expect(coverTrialJudges(trial([pat('Buried Excellent')]))).toBe('Pat Donovan');
    expect(coverTrialJudges(trial([pat()]))).toBe('Pat Donovan');
  });

  it('says the same on the one line that replaces the rows', () => {
    expect(all(trial([pat()]), trial([]))).toBe('Judges: Pat Donovan, some to be announced');
    expect(all(trial([]), trial([]))).toBe('Judge to be announced');
    expect(all(trial([pat()]))).toBe('Judges: Pat Donovan');
  });
});
