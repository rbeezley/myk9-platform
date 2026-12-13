import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { useState } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';

import { render } from '@/test/utils/testUtils';
import { SecretaryCockpit } from './SecretaryCockpit';
import { resetHonouredAnchorForTests } from './cockpitAnchorHonoured';

// jsdom has no layout. Unmeasured (null) is the stacked layout; the anchor scroll waits for a
// measured width, so the test that restores one sets it.
const cockpitWidth = vi.hoisted(() => ({ value: null as number | null }));
// A finished class's scores read from Show Desk's shared results read (MYK9-2693): not under test.
vi.mock('./FocusedClassResults', () => ({
  FocusedClassResults: () => <div data-testid="focused-class-results" />,
}));
vi.mock('@/hooks/useElementWidth', () => ({
  useElementWidth: () => ({ ref: { current: null }, width: cockpitWidth.value }),
}));
import type { SecretaryCockpitSnapshot } from './secretaryCockpitTypes';
import { writeAttentionOpenChoice } from './attentionOpenChoice';

const snapshot: SecretaryCockpitSnapshot = {
  showId: 'show-1',
  timeZone: 'America/Chicago',
  registryId: 'AKC',
  now: new Date('2026-07-20T14:00:00.000Z'),
  printTrackingInUse: true,
  checklistInUse: true,
  trials: [{ id: 'trial-1', date: '2026-07-20', number: '1', order: 0 }],
  classes: [
    {
      id: 'class-1',
      trialId: 'trial-1',
      name: 'Container Novice',
      classOrder: 0,
      lifecycle: 'not-started',
      entryCount: 10,
      scoredCount: 0,
      actions: [],
      paperwork: [],
      entryRows: [],
      attention: Array.from({ length: 5 }, (_, index) => ({
        id: `issue-${index + 1}`,
        // One blocker and four routine items: the open strip shows every blocker, then fills to three.
        kind: index === 0 ? ('blocker' as const) : ('administrative' as const),
        label: `Issue ${index + 1}`,
        reason: `Resolve issue ${index + 1}`,
        destination: { kind: 'href' as const, href: `/issues/${index + 1}` },
      })),
    },
  ],
};

describe('SecretaryCockpit attention remainder', () => {
  it('expands every ranked issue instead of leaving the remainder unreachable', async () => {
    // Needs attention starts folded (MYK9-2968); this reads the open strip.
    writeAttentionOpenChoice(true);
    const { user } = render(
      <SecretaryCockpit snapshot={snapshot} canManageShow onCommand={vi.fn()} />,
      { initialRoute: '/shows/show-1/show-day' }
    );

    const focusedClass = screen.getByRole('button', { name: 'Container Novice' });
    expect(focusedClass).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('cockpit-anchor-class-1')?.className).toContain(
      'shadow-[inset_4px_0_0_0_var(--primary)]'
    );
    const attentionStrip = screen.getByRole('region', { name: /needs attention/i });
    const issueLinks = () =>
      within(attentionStrip)
        .getAllByRole('link')
        .filter(link => link.getAttribute('href')?.startsWith('/issues/'));

    expect(issueLinks()).toHaveLength(3);
    // One strip of pills, each naming its class (layout A).
    expect(issueLinks()[0]).toHaveTextContent('Container Novice · Issue 1');
    await user.click(screen.getByRole('button', { name: 'View 2 more issues' }));
    expect(issueLinks()).toHaveLength(5);
  });
});

function twoClassSnapshot(): SecretaryCockpitSnapshot {
  const base = snapshot.classes[0]!;
  return {
    ...snapshot,
    classes: [
      { ...base, attention: [] },
      { ...base, id: 'class-2', name: 'Interior Novice', classOrder: 1, attention: [] },
    ],
  };
}

describe('SecretaryCockpit class selection (show home overview)', () => {
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  beforeEach(() => {
    resetHonouredAnchorForTests();
  });
  afterEach(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('focuses the selected class without scrolling the page', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const { user } = render(
      <SecretaryCockpit snapshot={twoClassSnapshot()} canManageShow onCommand={vi.fn()} />,
      { initialRoute: '/shows/show-1' }
    );
    scrollIntoView.mockClear();

    await user.click(screen.getByRole('button', { name: 'Interior Novice' }));

    expect(screen.getByRole('button', { name: 'Interior Novice' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    // The secretary is looking at the row they clicked. Moving the page carried
    // the focused panel off screen and slid rows under the pointer.
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('still restores the anchored class when the page opens with one', () => {
    cockpitWidth.value = 700;
    onTestFinished(() => {
      cockpitWidth.value = null;
    });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(<SecretaryCockpit snapshot={twoClassSnapshot()} canManageShow onCommand={vi.fn()} />, {
      initialRoute: '/shows/show-1?focus=class-2&anchor=class-2',
    });

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toHaveAttribute('id', 'cockpit-anchor-class-2');
  });

  it('does not scroll to its own anchor when the page remounts on the same history entry', () => {
    cockpitWidth.value = 700;
    onTestFinished(() => {
      cockpitWidth.value = null;
    });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const cockpit = (
      <SecretaryCockpit snapshot={twoClassSnapshot()} canManageShow onCommand={vi.fn()} />
    );
    const view = render(cockpit, { initialRoute: '/shows/show-1?focus=class-2&anchor=class-2' });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    // The window crossing `lg` swaps the split for a bare outlet: unmount, then mount again.
    view.unmount();
    render(cockpit, { initialRoute: '/shows/show-1?focus=class-2&anchor=class-2' });

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('scrolls again when a returnTo link arrives on a new history entry', async () => {
    cockpitWidth.value = 700;
    onTestFinished(() => {
      cockpitWidth.value = null;
    });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    function Harness() {
      const navigate = useNavigate();
      return (
        <>
          <button onClick={() => navigate('/elsewhere')}>Leave</button>
          <button onClick={() => navigate('/shows/show-1?focus=class-2&anchor=class-2')}>
            Return
          </button>
          <Routes>
            <Route
              path="/shows/show-1"
              element={
                <SecretaryCockpit snapshot={twoClassSnapshot()} canManageShow onCommand={vi.fn()} />
              }
            />
            <Route path="/elsewhere" element={<p>Elsewhere</p>} />
          </Routes>
        </>
      );
    }
    const { user } = render(<Harness />, {
      initialRoute: '/shows/show-1?focus=class-2&anchor=class-2',
    });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Leave' }));
    await user.click(screen.getByRole('button', { name: 'Return' }));

    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('does not scroll after the cockpit rewrote its own URL and then remounted', () => {
    cockpitWidth.value = 700;
    onTestFinished(() => {
      cockpitWidth.value = null;
    });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    // No `focus` in the URL: the cockpit writes it back with `replace`, minting a new key.
    function Remountable() {
      const [mounted, setMounted] = useState(true);
      return (
        <>
          <button onClick={() => setMounted(m => !m)}>Toggle</button>
          {mounted && (
            <SecretaryCockpit snapshot={twoClassSnapshot()} canManageShow onCommand={vi.fn()} />
          )}
        </>
      );
    }
    const { user } = render(<Remountable />, { initialRoute: '/shows/show-1?anchor=class-2' });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    return user.click(screen.getByRole('button', { name: 'Toggle' })).then(async () => {
      await user.click(screen.getByRole('button', { name: 'Toggle' }));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    });
  });

  it('does not scroll to the default class when the page opens', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    window.history.replaceState(null, '', '/shows/show-1');
    render(<SecretaryCockpit snapshot={twoClassSnapshot()} canManageShow onCommand={vi.fn()} />, {
      initialRoute: '',
    });

    // Recorded for a returnTo link, without moving the page now.
    expect(window.location.search).toContain('focus=class-1&anchor=class-1');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('drops a pending return scroll once the secretary starts using the page', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const view = render(
      <SecretaryCockpit
        snapshot={{ ...twoClassSnapshot(), classes: [] }}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1?focus=class-2&anchor=class-2' }
    );

    window.dispatchEvent(new Event('wheel'));
    view.rerender(
      <SecretaryCockpit snapshot={twoClassSnapshot()} canManageShow onCommand={vi.fn()} />
    );

    expect(screen.getByRole('button', { name: 'Interior Novice' })).toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('selects a class from anywhere on its card', async () => {
    const { user } = render(
      <SecretaryCockpit snapshot={twoClassSnapshot()} canManageShow onCommand={vi.fn()} />,
      { initialRoute: '/shows/show-1' }
    );
    const card = document.getElementById('cockpit-anchor-class-2')!;
    const nameButton = within(card).getByRole('button', { name: 'Interior Novice' });
    expect(nameButton).toHaveAttribute('aria-pressed', 'false');

    // The card's status line, well below the name row.
    await user.click(within(card).getByTestId('class-status-line'));
    expect(nameButton).toHaveAttribute('aria-pressed', 'true');
  });

  it('gives each class card its status badge and no checklist strip (MYK9-1782, MYK9-2143)', () => {
    render(<SecretaryCockpit snapshot={twoClassSnapshot()} canManageShow onCommand={vi.fn()} />, {
      initialRoute: '/shows/show-1',
    });
    const card = document.getElementById('cockpit-anchor-class-2')!;

    expect(within(card).queryByTestId('class-checklist-strip')).toBeNull();
    expect(within(card).queryByText(/steps done/)).toBeNull();
    expect(within(card).getByTestId('class-status-line')).toHaveTextContent('Not started');
    expect(within(card).getByText('Judge to be announced')).toBeInTheDocument();
  });

  it('marks a class on the Needs attention list with a red dot', () => {
    const flaggedSnapshot = twoClassSnapshot();
    const [first, second] = flaggedSnapshot.classes;
    render(
      <SecretaryCockpit
        snapshot={{
          ...flaggedSnapshot,
          classes: [{ ...first!, attention: snapshot.classes[0]!.attention }, second!],
        }}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1' }
    );

    expect(
      within(document.getElementById('cockpit-anchor-class-1')!).getByTestId('class-attention-dot')
    ).toBeInTheDocument();
    expect(
      within(document.getElementById('cockpit-anchor-class-2')!).queryByTestId(
        'class-attention-dot'
      )
    ).toBeNull();
  });

  it('reads In progress with "N of M scored" once scoring has begun', () => {
    const base = twoClassSnapshot();
    const snapshotScoring: SecretaryCockpitSnapshot = {
      ...base,
      classes: base.classes.map(cls =>
        cls.id === 'class-2'
          ? { ...cls, lifecycle: 'in-progress', entryCount: 3, scoredCount: 1 }
          : cls
      ),
    };
    render(<SecretaryCockpit snapshot={snapshotScoring} canManageShow onCommand={vi.fn()} />, {
      initialRoute: '/shows/show-1',
    });
    const scoring = document.getElementById('cockpit-anchor-class-2')!;

    const scoringStatus = within(scoring).getByTestId('class-status-line');
    expect(scoringStatus).toHaveTextContent('In progress');
    expect(scoringStatus).toHaveTextContent('1 of 3 scored');
    expect(
      within(document.getElementById('cockpit-anchor-class-1')!).getByTestId('class-status-line')
    ).toHaveTextContent('Not started');
  });

  it('writes the URL once per click on the class name', async () => {
    // A real browser history: a memory router folds two same-tick writes into
    // one render, which hid the name button and its row both handling a click.
    window.history.replaceState(null, '', '/shows/show-1');
    const { user } = render(
      <SecretaryCockpit snapshot={twoClassSnapshot()} canManageShow onCommand={vi.fn()} />,
      { initialRoute: '' }
    );
    const replaceState = vi.spyOn(window.history, 'replaceState');
    const pushState = vi.spyOn(window.history, 'pushState');

    await user.click(screen.getByRole('button', { name: 'Interior Novice' }));

    expect(replaceState.mock.calls.length + pushState.mock.calls.length).toBe(1);
    expect(window.location.search).toContain('focus=class-2');
  });
});

describe('SecretaryCockpit Results hand-off (MYK9-1032)', () => {
  const withLifecycles = (...lifecycles: ('complete' | 'in-progress' | 'cancelled')[]) => ({
    ...snapshot,
    classes: lifecycles.map((lifecycle, index) => ({
      ...snapshot.classes[0]!,
      id: `class-${index + 1}`,
      name: `Class ${index + 1}`,
      classOrder: index,
      lifecycle,
      attention: [],
    })),
  });

  it('links to Results only once every class is complete', () => {
    const open = render(
      <SecretaryCockpit
        snapshot={withLifecycles('complete', 'in-progress')}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1' }
    );
    expect(screen.queryByTestId('cockpit-results-handoff')).toBeNull();
    open.unmount();

    render(
      <SecretaryCockpit
        snapshot={withLifecycles('complete', 'complete', 'cancelled')}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1' }
    );
    const handoff = screen.getByTestId('cockpit-results-handoff');
    expect(handoff).toHaveTextContent(
      "Every class is complete. Post each class here; the judge's initials and closing the show are on Finish."
    );
    expect(within(handoff).getByRole('link', { name: 'Review remaining tasks' })).toHaveAttribute(
      'href',
      '/shows/show-1/results#finish-the-show'
    );
  });
});

// MYK9-2693 (Codex round 3): the pick lives in the address, so a Fix round trip keeps it.
describe('SecretaryCockpit picked class survives a round trip', () => {
  function finishedUnderFilter(): SecretaryCockpitSnapshot {
    const base = snapshot.classes[0]!;
    return {
      ...snapshot,
      classes: [
        { ...base, lifecycle: 'in-progress', attention: [] },
        {
          ...base,
          id: 'class-2',
          name: 'Interior Novice',
          classOrder: 1,
          lifecycle: 'complete',
          attention: [],
        },
      ],
    };
  }
  const desk = '/shows/show-1?filter=in-progress&focus=class-2&anchor=class-2';

  it('reopens a picked class the In progress filter hides, with its scores and Post', () => {
    render(
      <SecretaryCockpit snapshot={finishedUnderFilter()} canManageShow onCommand={vi.fn()} />,
      { initialRoute: `${desk}&pick=class-2` }
    );
    expect(screen.getByTestId('focused-class-results')).toBeInTheDocument();
  });

  it('does not open a hidden class the address only focused by default', () => {
    render(
      <SecretaryCockpit snapshot={finishedUnderFilter()} canManageShow onCommand={vi.fn()} />,
      { initialRoute: desk }
    );
    expect(screen.queryByTestId('focused-class-results')).not.toBeInTheDocument();
  });

  it('records a click as the pick in the address', async () => {
    function Address() {
      return <output data-testid="address">{useLocation().search}</output>;
    }
    const { user } = render(
      <>
        <SecretaryCockpit snapshot={twoClassSnapshot()} canManageShow onCommand={vi.fn()} />
        <Address />
      </>,
      { initialRoute: '/shows/show-1' }
    );
    await user.click(screen.getByRole('button', { name: 'Interior Novice' }));
    expect(new URLSearchParams(screen.getByTestId('address').textContent ?? '').get('pick')).toBe(
      'class-2'
    );
  });
});
