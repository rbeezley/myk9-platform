import { beforeEach, describe, expect, it, vi } from 'vitest';

import { render, screen, within } from '@/test/utils/testUtils';

import { ClassScoringSwitch, JudgeScoringChoice } from './FocusedClassScoring';
import { judgeScoringModel } from './classScoringModel';
import type { SecretaryCockpitClass } from './secretaryCockpitTypes';

const cls = (over: Partial<SecretaryCockpitClass>) =>
  ({
    id: 'c',
    judgeId: 'j1',
    lifecycle: 'not-started',
    scoresOnPaper: null,
    ...over,
  }) as SecretaryCockpitClass;

const judgeModel = (
  classes: SecretaryCockpitClass[],
  usesDeviceScoring: boolean | undefined = true
) => judgeScoringModel(classes, 'j1', usesDeviceScoring);

const onChoose = vi.fn();
const onToggle = vi.fn();

describe('Show Desk scoring controls (MYK9-1971, MYK9-2856)', () => {
  beforeEach(() => {
    onChoose.mockReset();
    onToggle.mockReset();
  });

  const renderSwitch = (onPaper: boolean | null, usesDeviceScoring: boolean | undefined = true) =>
    render(
      <ClassScoringSwitch
        className="Container Novice"
        onPaper={onPaper}
        showUsesDeviceScoring={usesDeviceScoring}
        onChoose={onChoose}
      />
    );

  it('presses the current half, names the show default, and reports a tap on the other', async () => {
    const { user } = renderSwitch(false);
    expect(screen.getByRole('button', { name: 'On a phone' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByText('Show default: on a phone.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'On paper' }));
    expect(onChoose).toHaveBeenCalledWith(true);
  });

  it('reports a tap on phone for a class that is on paper now', async () => {
    const { user } = renderSwitch(true, false);
    await user.click(screen.getByRole('button', { name: 'On a phone' }));
    expect(onChoose).toHaveBeenCalledWith(false);
  });

  it('presses neither half and names no default while the show switch is unknown', async () => {
    // The describe's default argument would turn undefined back into true.
    const { user } = render(
      <ClassScoringSwitch
        className="N"
        onPaper={null}
        showUsesDeviceScoring={undefined}
        onChoose={onChoose}
      />
    );
    for (const name of ['On paper', 'On a phone']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false');
    }
    expect(screen.queryByText(/Show default/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'On a phone' }));
    expect(onChoose).toHaveBeenCalledWith(false);
    await user.click(screen.getByRole('button', { name: 'On paper' }));
    expect(onChoose).toHaveBeenCalledWith(true);
  });

  it('lets both halves wrap on a narrow phone and keeps the 44px target (MYK9-2318)', () => {
    renderSwitch(false);
    const buttons = within(screen.getByRole('group')).getAllByRole('button');
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button).toHaveClass('h-auto', 'min-h-11', 'whitespace-normal', 'text-left');
      expect(button).not.toHaveClass('h-11');
      expect(button).not.toHaveClass('whitespace-nowrap');
    }
  });

  const renderBox = (classes: SecretaryCockpitClass[], onPaper: boolean | null, checked = false) =>
    render(
      <JudgeScoringChoice
        judgeName="Pat Lee"
        model={judgeModel(classes)}
        onPaper={onPaper}
        checked={checked}
        onToggle={onToggle}
      />
    );

  it('says how many classes the box reaches and which way, unchecked', async () => {
    const { user } = renderBox(
      [cls({ id: 'c1' }), cls({ id: 'c2' }), cls({ id: 'c3', lifecycle: 'complete' })],
      false
    );
    const box = screen.getByRole('checkbox', {
      name: "Score all 2 of Pat Lee's unfinished classes on a phone",
    });
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription(
      'All 2 are on a phone now. 1 finished or cancelled class does not change.'
    );
    await user.click(box);
    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it('gives the counts when the classes are mixed, and what Save will do once checked', () => {
    renderBox(
      [
        cls({ id: 'a', scoresOnPaper: true }),
        cls({ id: 'b', scoresOnPaper: true }),
        cls({ id: 'c' }),
      ],
      true,
      true
    );
    expect(
      screen.getByRole('checkbox', {
        name: "Score all 3 of Pat Lee's unfinished classes on paper",
      })
    ).toHaveAccessibleDescription(
      'Now 2 are on paper and 1 on a phone. All 3, on every day of this show, change when you save.'
    );
  });

  it('is disabled while the way to copy is unknown', () => {
    renderBox([cls({ id: 'a' })], null);
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-disabled', 'true');
  });
});
