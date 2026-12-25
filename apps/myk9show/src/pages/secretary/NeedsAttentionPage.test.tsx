import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useNavigationType } from 'react-router-dom';

import { render } from '@/test/utils/testUtils';
import type { ShowAttentionView } from '@/features/show-map/useShowAttention';

import NeedsAttentionPage from './NeedsAttentionPage';

const state = vi.hoisted(() => ({
  attention: null as unknown,
  show: { id: 'show-1' } as unknown,
  cardHasContent: false,
}));

vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({ show: state.show, isLoading: false }),
}));
vi.mock('@/features/show-map/cockpit/WaitlistSpotChoice', () => ({
  WaitlistSpotChoice: ({ onHasContent }: { onHasContent?: (has: boolean) => void }) => {
    const hasContent = state.cardHasContent;
    useEffect(() => {
      onHasContent?.(hasContent);
    }, [hasContent, onHasContent]);
    return <div data-testid="waitlist-card" />;
  },
}));
vi.mock('@/features/show-map/useShowAttention', () => ({
  useShowAttention: () => state.attention,
}));

function attention(overrides: Partial<ShowAttentionView>): ShowAttentionView {
  return {
    items: [],
    count: 0,
    incomplete: false,
    pending: false,
    countLabel: '0',
    urgentIncidents: 0,
    blockerCount: 0,
    classNameById: new Map(),
    waitlist: null,
    waitlistPending: false,
    trialLabelById: new Map(),
    timeZone: null,
    publish: {
      show: { id: 'show-1' } as never,
      isDraft: false,
      required: { state: 'ready', blockers: [] },
      registryItems: [],
      registry: null,
      registryChecking: false,
      count: 0,
      unread: false,
    },
    ...overrides,
  };
}

function renderPage() {
  return render(
    <Routes>
      <Route path="/shows/:id/attention" element={<NeedsAttentionPage />} />
    </Routes>,
    { initialRoute: '/shows/show-1/attention' }
  );
}

describe('NeedsAttentionPage (MYK9-3254)', () => {
  beforeEach(() => {
    state.show = { id: 'show-1' };
  });

  it('lists blockers first, then other work, each linking to where it is cleared', () => {
    state.attention = attention({
      count: 2,
      countLabel: '2',
      items: [
        {
          id: 'judge',
          kind: 'blocker',
          label: 'Set a judge for Exterior Masters',
          reason: 'x',
          classId: 'c1',
          destination: { kind: 'command', commandId: 'open-schedule:class:c1' },
        },
        {
          id: 'review',
          kind: 'preparation',
          label: '4 entries waiting for review',
          reason: 'x',
          destinationName: 'Entry Forms',
          destination: { kind: 'href', href: '/shows/show-1/entries?tab=registrations' },
        },
      ],
    });
    renderPage();

    // The tab label carries the count; the heading does not repeat it (MYK9-3285).
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Needs Attention$/);
    const headings = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent);
    expect(headings).toEqual(['Blocking the show', 'Other work']);
    expect(
      screen.getByRole('link', { name: /^Open Show Desk: .*Exterior Masters/ })
    ).toHaveAttribute('href', '/shows/show-1?focus=c1');
    expect(
      screen.getByRole('link', { name: /^Open Entry Forms: .*4 entries waiting for review/ })
    ).toHaveAttribute('href', '/shows/show-1/entries?tab=registrations');
  });

  it('says plainly when nothing needs attention', () => {
    state.attention = attention({});
    renderPage();
    expect(screen.getByText('Nothing needs attention.')).toBeInTheDocument();
  });

  it('waits to say "nothing" while a check is still on its way (MYK9-3254)', () => {
    state.attention = attention({ pending: true });
    renderPage();
    expect(screen.queryByText('Nothing needs attention.')).not.toBeInTheDocument();
    expect(screen.getByText(/Still checking/)).toBeInTheDocument();
  });

  it('keeps the reconnect advice back until a pending check has settled', () => {
    state.attention = attention({ pending: true, incomplete: true, countLabel: '?' });
    renderPage();
    expect(screen.getByText(/Still checking/)).toBeInTheDocument();
    expect(screen.queryByText(/Some checks could not run/)).not.toBeInTheDocument();
  });

  it('never claims "nothing" when a check could not run', () => {
    state.attention = attention({ incomplete: true, countLabel: '?' });
    renderPage();
    expect(screen.queryByText('Nothing needs attention.')).not.toBeInTheDocument();
    expect(screen.getByText(/Some checks could not run/)).toBeInTheDocument();
  });

  it('names the class on each row and gives the reason when it adds something', () => {
    state.attention = attention({
      count: 2,
      countLabel: '2',
      classNameById: new Map([
        ['c1', 'Interior Novice A'],
        ['c2', 'Interior Novice B'],
      ]),
      items: [
        {
          id: 'sig-c1',
          kind: 'blocker',
          label: "Collect judge's initials",
          reason: 'The judge has not initialed the scoresheet',
          classId: 'c1',
          destination: { kind: 'command', commandId: 'x' },
        },
        {
          id: 'sig-c2',
          kind: 'blocker',
          label: "Collect judge's initials",
          reason: "Collect judge's initials",
          classId: 'c2',
          destination: { kind: 'command', commandId: 'y' },
        },
      ],
    });
    renderPage();
    expect(screen.getByText(/Interior Novice A · Collect judge's initials/)).toBeInTheDocument();
    expect(screen.getByText(/Interior Novice B · Collect judge's initials/)).toBeInTheDocument();
    expect(screen.getByText('The judge has not initialed the scoresheet')).toBeInTheDocument();
  });

  it('shows the empty state again once the last waitlist offer is dismissed, on the same page', () => {
    state.attention = attention({});
    state.cardHasContent = true;
    const { rerender } = renderPage();
    expect(screen.queryByText('Nothing needs attention.')).toBeNull();
    state.cardHasContent = false;
    rerender(
      <Routes>
        <Route path="/shows/:id/attention" element={<NeedsAttentionPage />} />
      </Routes>
    );
    expect(screen.getByText('Nothing needs attention.')).toBeInTheDocument();
  });

  it('lists what publishing needs first, and never reads clear while a registry item waits (MYK9-3285)', () => {
    state.attention = attention({
      count: 2,
      countLabel: '2',
      publish: {
        show: { id: 'show-1' } as never,
        isDraft: false,
        required: { state: 'ready', blockers: [] },
        registryItems: [
          {
            id: 'eventNumber',
            key: 'eventNumber-0',
            message: 'AKC requires an event number for link-one. Add it in Edit trial.',
            href: '/shows/show-1',
          },
        ],
        registry: 'AKC',
        registryChecking: false,
        count: 1,
        unread: false,
      },
    });
    renderPage();
    expect(screen.queryByText('Nothing needs attention.')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'AKC still needs (1)' })).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /^Add event number: AKC requires an event number/ })
    ).toHaveAttribute('href', '/shows/show-1');
  });

  // MYK9-3585: a pushed entry would leave this tab in history twice.
  it('replaces the history entry when Add event number opens over this tab', async () => {
    state.attention = attention({
      count: 1,
      countLabel: '1',
      publish: {
        show: { id: 'show-1' } as never,
        isDraft: false,
        required: { state: 'ready', blockers: [] },
        registryItems: [
          {
            id: 'eventNumber',
            key: 'eventNumber:0',
            message: 'AKC requires an event number for link-one. Add it in Edit trial.',
            href: '/shows/show-1/attention?editTrial=t1',
          },
        ],
        registry: 'AKC',
        registryChecking: false,
        count: 1,
        unread: false,
      },
    });
    function NavigationProbe() {
      return <div data-testid="navigation">{useNavigationType()}</div>;
    }
    render(
      <>
        <NavigationProbe />
        <Routes>
          <Route path="/shows/:id/attention" element={<NeedsAttentionPage />} />
        </Routes>
      </>,
      { initialRoute: '/shows/show-1/attention' }
    );
    await userEvent.click(screen.getByRole('link', { name: /^Add event number/ }));
    expect(screen.getByTestId('navigation')).toHaveTextContent('REPLACE');
  });
});
