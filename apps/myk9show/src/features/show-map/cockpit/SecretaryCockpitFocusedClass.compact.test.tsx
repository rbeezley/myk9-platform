import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';

import { SecretaryCockpitFocusedClass } from './SecretaryCockpitFocusedClass';
import type { FocusedClassEditAction } from './FocusedClassActionsMenu';
import { expectedStartValue } from './focusedClassTiming';
import type { FocusedClassPinMode } from '@/components/shows/ShowDetails/showStickyLayout';
import type { FocusedClassModel, SecretaryCockpitClass } from './secretaryCockpitTypes';

/**
 * MYK9-1989: where the class header pins (from lg), it is compact so a laptop shows the entries.
 * The settings live in Edit class (MYK9-2379) and the entries come before the In ring tile and checklist. Below lg (pinMode none) the card keeps its full layout.
 */

// The Requirements row reads the class replica; these tests do not exercise it.
vi.mock('@/features/at-show/useLiveClasses', () => ({ useLiveClasses: () => null }));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'user-1', email: 'secretary@example.com', user_metadata: {} },
    hasRole: () => true,
  }),
}));
vi.mock('@/services/replication', () => ({
  replicatedPaperworkPrintsTable: { confirmPrinted: vi.fn(), voidPrint: vi.fn() },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/features/show-workbench/workbenchAnnouncementPost', () => ({
  useWorkbenchAnnouncementPost: () => ({ postAnnouncement: vi.fn() }),
}));

const TZ = 'America/Chicago';

const focused: FocusedClassModel = {
  id: 'class-1',
  trialId: 'trial-1',
  name: 'Container Novice',
  timeLabel: '9:00 AM',
  scheduledStart: '09:00',
  expectedStart: '9:00 AM',
  startedLabel: null,
  finishedLabel: null,
  lifecycle: { evidence: 'recorded', value: 'not-started' },
  progress: { evidence: 'computed', value: { completed: 0, total: 8 } },
  judgeName: 'Pat Donovan',
  attentionCount: 0,
  closeout: 'none',
  cardStatus: { progress: null, inRing: null, nextUp: [], nextStep: null },
  printTrackingInUse: true,
  actualStart: { evidence: 'unknown', value: null },
  actualFinish: { evidence: 'unknown', value: null },
  paperwork: [],
  entryRows: [],
  entries: [],
  entriesHidden: 0,
  entriesHeld: 0,
  entriesFiltered: 0,
};

const sourceClass: SecretaryCockpitClass = {
  id: 'class-1',
  trialId: 'trial-1',
  name: 'Container Novice',
  classOrder: 0,
  scheduledStart: '09:00',
  lifecycle: 'not-started',
  entryCount: 8,
  scoredCount: 0,
  attention: [],
  actions: [],
  paperwork: [],
  entryRows: [],
};

function renderClass(
  pinMode: FocusedClassPinMode,
  model: FocusedClassModel = focused,
  editClass?: FocusedClassEditAction
) {
  return render(
    <SecretaryCockpitFocusedClass
      showId="show-1"
      focused={model}
      sourceClass={sourceClass}
      trial={{ id: 'trial-1', date: '2026-07-20', number: '1', order: 0 }}
      attention={[]}
      timeZone={TZ}
      pinMode={pinMode}
      canManageShow
      onCommand={vi.fn()}
      editClass={editClass}
    />
  );
}

/** True when `a` comes before `b` in the document. */
const before = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('SecretaryCockpitFocusedClass compact header (MYK9-1989)', () => {
  it('pinned, is two short lines: the name and buttons, then the status and values', () => {
    renderClass('panel', focused, { disabled: false, onSelect: vi.fn() });
    expect(screen.getByTestId('focused-class-header')).toHaveAttribute('data-compact', 'true');

    const summary = screen.getByTestId('focused-class-summary');
    const expected = expectedStartValue(sourceClass, TZ);
    expect(expected).not.toBe('');
    expect(summary).toHaveTextContent('Not started');
    expect(summary).toHaveTextContent('Judge Pat Donovan');
    expect(summary).toHaveTextContent(`Expected ${expected}`);
    // The approved mockup's second line (MYK9-2968): the status and values sit under the name,
    // so the header is two lines at every width, never three. It still stays under 80px
    // (showDeskEntriesAboveFold.spec.ts, MYK9-2379).
    expect(screen.getByRole('heading', { level: 2 }).parentElement?.contains(summary)).toBe(false);

    expect(screen.queryByRole('button', { name: 'Class settings' })).not.toBeInTheDocument();
    expect(screen.queryByText('Expected start')).not.toBeInTheDocument();
    // Edit class is the menu's first item, not a second button beside it (owner, MYK9-2968).
    expect(screen.queryByRole('button', { name: /^Edit class/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions for Container Novice' })).toBeEnabled();
  });

  it('locks Edit class in the menu while a class edit is resolving or open', async () => {
    const { user } = renderClass('panel', focused, { disabled: true, onSelect: vi.fn() });
    await user.click(screen.getByRole('button', { name: 'Actions for Container Novice' }));
    expect(await screen.findByRole('menuitem', { name: 'Edit class' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('pinned, puts the one-line next step before the entries, with no In ring tile (MYK9-2968)', () => {
    renderClass('page');
    const entries = screen.getByRole('heading', { name: 'Entries in run order' });
    const checklist = screen.getByRole('heading', { name: 'Class checklist' });
    expect(before(checklist, entries)).toBe(true);
    expect(before(screen.getByTestId('focused-class-work'), entries)).toBe(true);
    expect(screen.queryByTestId('in-ring-tile')).not.toBeInTheDocument();
  });

  it('has no Checklist jump button: the checklist is one compact line now (MYK9-2380)', () => {
    renderClass('panel');
    expect(screen.queryByRole('button', { name: 'Checklist' })).not.toBeInTheDocument();
    expect(screen.getByTestId('class-checklist-summary')).toBeInTheDocument();
  });

  it('a newly picked class opens with its checklist steps hidden (MYK9-2380)', async () => {
    const { user, rerender } = renderClass('panel');
    await user.click(screen.getByRole('button', { name: 'Show steps' }));
    expect(screen.getByRole('button', { name: 'Hide steps' })).toBeInTheDocument();
    rerender(
      <SecretaryCockpitFocusedClass
        showId="show-1"
        focused={{ ...focused, id: 'class-2', name: 'Interior Novice' }}
        sourceClass={{ ...sourceClass, id: 'class-2', name: 'Interior Novice' }}
        trial={{ id: 'trial-1', date: '2026-07-20', number: '1', order: 0 }}
        attention={[]}
        timeZone={TZ}
        pinMode="panel"
        canManageShow
        onCommand={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Show steps' })).toBeInTheDocument();
  });

  it('unpinned (below lg), keeps the full card: the class menu, no fields, checklist before the entries', () => {
    renderClass('none', focused, { disabled: false, onSelect: vi.fn() });
    expect(screen.getByTestId('focused-class-header')).not.toHaveAttribute('data-compact');
    expect(screen.queryByRole('button', { name: 'Class settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Checklist' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions for Container Novice' })).toBeEnabled();
    expect(screen.queryByText('Expected start')).not.toBeInTheDocument();
    // The judge is a fact on the card now: nothing else says it below lg.
    expect(screen.getByTestId('focused-class-header')).toHaveTextContent('Judge Pat Donovan');
    const entries = screen.getByRole('heading', { name: 'Entries in run order' });
    const checklist = screen.getByRole('heading', { name: 'Class checklist' });
    expect(before(checklist, entries)).toBe(true);
  });
});

// MYK9-2143: beside its schedule card the header does not repeat what the card says.
describe('SecretaryCockpitFocusedClass header beside its schedule card', () => {
  function renderListed(pinMode: FocusedClassPinMode, canManageShow: boolean) {
    return render(
      <SecretaryCockpitFocusedClass
        showId="show-1"
        focused={focused}
        sourceClass={sourceClass}
        trial={{ id: 'trial-1', date: '2026-07-20', number: '1', order: 0 }}
        attention={[]}
        timeZone={TZ}
        pinMode={pinMode}
        cardListed
        canManageShow={canManageShow}
        onCommand={vi.fn()}
      />
    );
  }

  // MYK9-2968 (the approved mockup): the card scrolls away, the pinned header stays, so the
  // header says the judge and the times too. The entry count stays on the card.
  it('pinned, keeps the status, the judge and the times, and leaves the count to the card', () => {
    renderListed('panel', true);
    const summary = screen.getByTestId('focused-class-summary');
    expect(summary).toHaveTextContent('Not started');
    expect(summary).toHaveTextContent('Judge Pat Donovan');
    expect(summary).toHaveTextContent('Expected 09:00');
    expect(summary).not.toHaveTextContent(/entr(y|ies)/);
  });

  it('unpinned, shows no facts line under the name', () => {
    renderListed('none', true);
    const header = screen.getByTestId('focused-class-header');
    expect(header).not.toHaveTextContent(/entr(y|ies)/);
    expect(header).not.toHaveTextContent('Judge Pat Donovan');
  });

  it.each(['panel', 'none'] as const)(
    'keeps the judge as a fact for a viewer with no Judge field (%s)',
    pinMode => {
      renderListed(pinMode, false);
      const header = screen.getByTestId('focused-class-header');
      expect(header).toHaveTextContent('Judge Pat Donovan');
      expect(header).not.toHaveTextContent(/entr(y|ies)/);
    }
  );
});
