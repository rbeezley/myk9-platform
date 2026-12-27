import { describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { AssignJudgesToClasses, JudgeClassCount } from './JudgeClassAssignments';
import { UnsavedFieldsProvider, useReportUnsavedField } from '@/hooks/useUnsavedFields';
import { EditPanelContext, type EditPanelContextValue } from './useEditPanel';

const counts = new Map([
  ['judge-1', 8],
  ['judge-2', 1],
]);

describe('JudgeClassCount (MYK9-3661)', () => {
  it.each([
    ['judge-1', '8 classes'],
    ['judge-2', '1 class'],
    ['judge-3', 'No classes assigned'],
  ])('says how many classes %s has', (judgeId, text) => {
    render(<JudgeClassCount judgeId={judgeId} counts={counts} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('says nothing while the classes are not known', () => {
    render(<JudgeClassCount judgeId="judge-1" counts={null} />);
    expect(screen.queryByText(/class/i)).not.toBeInTheDocument();
  });
});

describe('AssignJudgesToClasses (MYK9-3661)', () => {
  const renderLink = (hasChanges: boolean) => {
    const onAssign = vi.fn();
    render(
      <EditPanelContext.Provider value={{ hasChanges } as unknown as EditPanelContextValue}>
        <AssignJudgesToClasses onAssign={onAssign} />
      </EditPanelContext.Provider>
    );
    return { onAssign, button: screen.getByRole('button', { name: 'Assign judges to classes' }) };
  };

  it('opens the class assignment flow', async () => {
    const { onAssign, button } = renderLink(false);
    await userEvent.click(button);
    expect(onAssign).toHaveBeenCalledTimes(1);
  });

  it('waits for unsaved changes to be saved', () => {
    const { button } = renderLink(true);
    expect(button).toBeDisabled();
    expect(screen.getByText(/Save your changes first/)).toBeInTheDocument();
  });
});

describe('AssignJudgesToClasses and a field with its own Save (MYK9-3661)', () => {
  function TypedAffiliation() {
    useReportUnsavedField(true);
    return null;
  }

  it('waits while a typed affiliation is unsaved', () => {
    render(
      <UnsavedFieldsProvider>
        <TypedAffiliation />
        <AssignJudgesToClasses onAssign={vi.fn()} />
      </UnsavedFieldsProvider>
    );

    expect(screen.getByRole('button', { name: 'Assign judges to classes' })).toBeDisabled();
  });
});
