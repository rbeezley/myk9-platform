import { describe, expect, it, vi } from 'vitest';

import type { ListedJudge } from '@/features/judges/listedJudges';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import { render, screen } from '@/test/utils/testUtils';

import { ShowEditJudgeList } from '../ShowEditJudgeList';
import { withClassJudges } from '../showRoster';

vi.mock('../JudgeAffiliationField', () => ({ JudgeAffiliation: () => null }));

const judge = (id: string, name: string): ListedJudge => ({
  id,
  name,
  numbers: [],
  credential: '',
  disciplines: '',
});
const judges = [judge('pat', 'Pat Donovan'), judge('robin', 'Robin Alvarez')];
const ticked: ShowJudgeAssignment[] = [
  { judgeId: 'pat', judgeName: 'Pat Donovan', assignedDate: '', hasShowLevelAssignment: true },
];

describe('Edit show judges with classes (MYK9-3698)', () => {
  it('lists a judge who has a class as on the show, without a way to untick them', () => {
    const roster = withClassJudges(ticked, new Map([['robin', 2]]), judges);

    render(
      <ShowEditJudgeList
        organization="AKC"
        judges={judges}
        unlisted={[]}
        assigned={roster}
        classCounts={new Map([['robin', 2]])}
        canOpenPeople={false}
        onToggle={vi.fn()}
      />
    );

    expect(screen.getByRole('heading', { name: 'On this show (2)' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Robin Alvarez/ })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(
      screen.getByText('To remove them, change the judge on each of their classes.')
    ).toBeInTheDocument();
  });

  it('adds nobody while the classes are not known, or when everyone is ticked already', () => {
    expect(withClassJudges(ticked, null, judges)).toBe(ticked);
    expect(withClassJudges(ticked, new Map([['pat', 1]]), judges)).toBe(ticked);
  });
});
