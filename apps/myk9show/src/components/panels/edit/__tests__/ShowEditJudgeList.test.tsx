import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { ListedJudge } from '@/features/judges/listedJudges';
import { ShowEditJudgeList } from '../ShowEditJudgeList';

vi.mock('../JudgeAffiliationField', () => ({ JudgeAffiliation: () => null }));

const judge = (id: string, name: string, number: string): ListedJudge => ({
  id,
  name,
  numbers: [number],
  credential: `AKC #${number}`,
  disciplines: 'Scent Work',
});

const judges = [
  judge('judge-1', 'Jane Smith', '12345'),
  judge('judge-2', 'John Smith', '67890'),
  judge('judge-3', 'Ana Ruiz', '24680'),
];

const onToggle = vi.fn();

function Harness() {
  const [assigned, setAssigned] = useState<ShowJudgeAssignment[]>([]);
  return (
    <ShowEditJudgeList
      organization="AKC"
      judges={judges}
      unlisted={[]}
      assigned={assigned}
      classCounts={null}
      canOpenPeople={false}
      onToggle={(judgeId, judgeName, checked) => {
        onToggle(judgeId, judgeName, checked);
        setAssigned(
          checked
            ? [{ judgeId, judgeName, hasShowLevelAssignment: true } as ShowJudgeAssignment]
            : []
        );
      }}
    />
  );
}

const names = () =>
  screen
    .queryAllByRole('checkbox')
    .map(box => box.closest('[data-judge]')?.getAttribute('data-judge'));
const search = () => screen.getByRole('searchbox', { name: 'Search by name or number' });

describe('ShowEditJudgeList (MYK9-3699)', () => {
  it.each([
    ['smith', ['judge-1', 'judge-2']],
    ['#246', ['judge-3']],
    ['smith 678', ['judge-2']],
  ])('narrows the judges by "%s"', async (term, expected) => {
    render(<Harness />);
    await userEvent.type(search(), term);
    expect(names()).toEqual(expected);
  });

  it('says so when nobody matches', async () => {
    render(<Harness />);
    await userEvent.type(search(), 'zzz');
    expect(screen.getByRole('status')).toHaveTextContent('No AKC judge matches “zzz”.');
  });

  it('keeps a ticked judge in sight while searching for the next one', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('checkbox', { name: /Ana Ruiz/ }));
    expect(onToggle).toHaveBeenCalledWith('judge-3', 'Ana Ruiz', true);
    expect(screen.getByRole('heading', { name: 'On this show (1)' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Ana Ruiz/ })).toHaveFocus();

    await userEvent.type(search(), 'jane');
    expect(names()).toEqual(['judge-3', 'judge-1']);
    await userEvent.clear(search());
    await userEvent.type(search(), 'ruiz');
    expect(screen.getByRole('status')).toHaveTextContent('Already on this show, listed above.');
  });

  it('moves focus to the search box when an unticked judge is filtered out of sight', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('checkbox', { name: /Ana Ruiz/ }));
    await userEvent.type(search(), 'jane');
    await userEvent.click(screen.getByRole('checkbox', { name: /Ana Ruiz/ }));
    expect(onToggle).toHaveBeenLastCalledWith('judge-3', 'Ana Ruiz', false);
    expect(search()).toHaveFocus();
  });
});
