/**
 * MYK9-3889 — a class the dog is already waiting for says so, with its place, instead of
 * offering the wait list again.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ElementCard } from '@/components/shows/RegistrationWorkflow/ClassSelectionStep.components';
import type { LevelInfo } from '@/components/shows/RegistrationWorkflow/ClassSelectionStep.types';
import { planCopy } from '@/components/shows/RegistrationWorkflow/ClassSelectionStep.copyPlan';

const REASON = 'This class is full. You can join the waitlist.';

const waiting: LevelInfo = {
  classId: 'c1',
  level: 'Advanced',
  section: undefined,
  displayLabel: 'Advanced',
  isSelected: false,
  isAlreadyEntered: false,
  isFull: true,
  allowsWaitlist: true,
  waitlistCount: 3,
  fullReason: REASON,
  waitlistPlace: { status: 'waiting', position: 2 },
};

function renderCard(level: LevelInfo, staff = false) {
  return render(
    <ElementCard
      dogName="Rex"
      element="Interior"
      levels={[level]}
      fee={30}
      isSingleClass={false}
      onToggle={vi.fn()}
      onFullClassChoice={staff ? vi.fn() : undefined}
    />
  );
}

describe('ElementCard — a class the dog already waits for (MYK9-3889)', () => {
  it('says the place, offers no second request and cannot be ticked', () => {
    renderCard(waiting);
    expect(screen.getByText('#2 on the waitlist')).toBeInTheDocument();
    expect(screen.queryByText('Full: join waitlist')).not.toBeInTheDocument();
    expect(screen.queryByText(REASON)).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('checkbox')).toHaveAccessibleDescription(/#2 on the waitlist/);
  });

  it('says a spot is offered', () => {
    renderCard({ ...waiting, waitlistPlace: { status: 'offered', position: 1 } });
    expect(screen.getByText('Waitlist spot offered')).toBeInTheDocument();
  });

  // The offer writes a pending-payment entry, so the class also reads as entered.
  it('says a spot is offered once the offer has its entry', () => {
    renderCard({
      ...waiting,
      isAlreadyEntered: true,
      waitlistPlace: { status: 'offered', position: 1 },
    });
    expect(screen.getByText('Waitlist spot offered')).toBeInTheDocument();
    expect(screen.queryByText('Already entered')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-disabled', 'true');
  });

  it('says only Already entered beside a leftover waiting row', () => {
    renderCard({ ...waiting, isAlreadyEntered: true });
    expect(screen.getByText('Already entered')).toBeInTheDocument();
    expect(screen.queryByText('#2 on the waitlist')).not.toBeInTheDocument();
  });

  it('can still be unticked when it is already in the cart', () => {
    renderCard({ ...waiting, isSelected: true });
    expect(screen.getByRole('checkbox')).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('stays open to enter when the class has room again', () => {
    renderCard({ ...waiting, isFull: false });
    expect(screen.getByText('#2 on the waitlist')).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('leaves show staff able to tick it', () => {
    renderCard(waiting, true);
    expect(screen.getByText('#2 on the waitlist')).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).not.toHaveAttribute('aria-disabled', 'true');
  });
});

describe('planCopy — a full class the dog already waits for (MYK9-3889)', () => {
  it('says so instead of telling the exhibitor to join', () => {
    const source = { ...waiting, classId: 's1', isFull: false, isSelected: true };
    delete source.waitlistPlace;
    const plan = planCopy({
      sourceTrialId: 't1',
      targetTrialIds: ['t2'],
      groupsByTrial: new Map([
        ['t1', [{ element: 'Interior', fee: 30, isSingleClass: false, levels: [source] }]],
        ['t2', [{ element: 'Interior', fee: 30, isSingleClass: false, levels: [waiting] }]],
      ]),
    });
    expect(plan.additions).toEqual([]);
    expect(plan.skipped.map(skip => skip.reason)).toEqual(['Already on the waitlist.']);
  });
});
