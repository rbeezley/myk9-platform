import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ComponentProps } from 'react';
import { AttentionNeededStrip } from '../AttentionNeededStrip';
import type { AttentionItem } from '@/hooks/useMyShows';

// Capture every props payload `Link` was rendered with so we can assert no
// handlers (onClick, etc.) are wired onto navigation anchors. The DOM-level
// `onclick` attribute check is insufficient because React doesn't project
// synthetic `onClick` handlers to the `onclick` HTML attribute.
const linkPropCaptures: Array<Record<string, unknown>> = [];

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    Link: (props: ComponentProps<typeof actual.Link>) => {
      linkPropCaptures.push(props as unknown as Record<string, unknown>);
      return <actual.Link {...props} />;
    },
  };
});

vi.mock('../ReviewEntriesChoice', () => ({
  ReviewEntriesChoice: ({
    showId,
    live,
    fallback,
    fillFirst,
  }: {
    fillFirst: boolean;
    showId: string;
    live: boolean;
    fallback: React.ReactNode;
  }) => (
    <div
      data-testid="review-choice"
      data-show-id={showId}
      data-live={String(live)}
      data-fill-first={String(fillFirst)}
    >
      {fallback}
    </div>
  ),
}));

beforeEach(() => {
  linkPropCaptures.length = 0;
  localStorage.clear();
});

function renderStrip(items: AttentionItem[]) {
  return render(
    <MemoryRouter>
      <AttentionNeededStrip items={items} />
    </MemoryRouter>
  );
}

describe('AttentionNeededStrip', () => {
  it('renders null when items is empty', () => {
    const { container } = renderStrip([]);
    expect(container.firstChild).toBeNull();
  });

  it('renders an unknown placeholder instead of a confident zero when count loading fails', () => {
    render(
      <MemoryRouter>
        <AttentionNeededStrip items={[]} countFailed />
      </MemoryRouter>
    );

    expect(screen.getByText('\u2014 items need attention across your shows')).toBeInTheDocument();
  });

  it('renders the "Needs attention" header when items exist', () => {
    renderStrip([
      {
        showId: 's1',
        showName: 'Spring Trial',
        kind: 'urgent',
        text: 'Check-in open',
        href: '/shows/s1',
      },
    ]);
    expect(screen.getByText(/needs attention/i)).toBeInTheDocument();
  });

  it('renders each item text and show name', () => {
    renderStrip([
      {
        showId: 's1',
        showName: 'Spring Trial',
        kind: 'urgent',
        text: 'Check-in open',
        href: '/shows/s1',
      },
      {
        showId: 's2',
        showName: 'Fall Classic',
        kind: 'info',
        text: 'Entries close in 3 days',
        href: '/shows/s2',
      },
    ]);
    expect(screen.getByText('Check-in open')).toBeInTheDocument();
    expect(screen.getByText('Spring Trial')).toBeInTheDocument();
    expect(screen.getByText('Entries close in 3 days')).toBeInTheDocument();
    expect(screen.getByText('Fall Classic')).toBeInTheDocument();
  });

  it('links each item to its href', () => {
    renderStrip([
      {
        showId: 's1',
        showName: 'Spring Trial',
        kind: 'urgent',
        text: 'Check-in open',
        href: '/shows/s1/show-day',
      },
    ]);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/shows/s1/show-day');
  });

  it('renders multiple items as separate links', () => {
    renderStrip([
      { showId: 's1', showName: 'A', kind: 'urgent', text: 'Item 1', href: '/shows/s1' },
      { showId: 's2', showName: 'B', kind: 'info', text: 'Item 2', href: '/shows/s2' },
      { showId: 's3', showName: 'C', kind: 'info', text: 'Item 3', href: '/shows/s3' },
    ]);
    expect(screen.getAllByRole('link')).toHaveLength(3);
  });

  it('defaults long attention queues collapsed, expands on demand, and persists the choice', async () => {
    const user = userEvent.setup();
    const items: AttentionItem[] = [
      { showId: 's1', showName: 'Show 1', kind: 'info', text: 'Item 1', href: '/shows/s1' },
      { showId: 's2', showName: 'Show 2', kind: 'info', text: 'Item 2', href: '/shows/s2' },
      { showId: 's3', showName: 'Show 3', kind: 'info', text: 'Item 3', href: '/shows/s3' },
      { showId: 's4', showName: 'Show 4', kind: 'info', text: 'Item 4', href: '/shows/s4' },
    ];

    const { unmount } = renderStrip(items);

    const toggle = screen.getByRole('button', { name: /show 4 attention items/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('4 items need attention across your shows')).toBeInTheDocument();
    const controlledId = toggle.getAttribute('aria-controls');
    expect(controlledId).toBeTruthy();
    const controlledContent = document.getElementById(controlledId!);
    expect(controlledContent).toHaveAttribute('hidden');
    expect(controlledContent).toHaveClass('hidden');
    expect(controlledContent).not.toHaveClass('block');
    expect(screen.queryByRole('link', { name: /item 1/i })).not.toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(controlledContent).not.toHaveAttribute('hidden');
    expect(controlledContent).toHaveClass('block');
    expect(controlledContent).not.toHaveClass('hidden');
    expect(screen.getAllByRole('link')).toHaveLength(4);

    unmount();
    renderStrip(items);

    expect(screen.getByRole('button', { name: /hide 4 attention items/i })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getAllByRole('link')).toHaveLength(4);
  });

  // D4 regression: the dashboard is a "where to go" surface, not an "act here"
  // surface. Every attention item MUST be a navigation primitive — no in-place
  // mutation buttons. This test fails if a future PR adds a `<button onClick={mutate}>`
  // inside the strip, forcing an explicit decision to either (a) keep the strip
  // nav-only and move the action elsewhere, or (b) update this assertion and the
  // plan that wrote it. See docs/plan-dashboard-refocus.md phase D4.
  it('renders only navigation primitives — no buttons / no mutation handlers', () => {
    const { container } = renderStrip([
      { showId: 's1', showName: 'Spring Trial', kind: 'urgent', text: 'Item A', href: '/shows/s1' },
      { showId: 's2', showName: 'Fall Classic', kind: 'info', text: 'Item B', href: '/shows/s2' },
    ]);
    // Every attention item is an <a> tag; the only button is the section-level
    // collapse toggle.
    expect(container.querySelectorAll('button')).toHaveLength(1);
    expect(container.querySelectorAll('a')).toHaveLength(2);
  });

  // L4 regression hardening: the original "no <button>" assertion above passes
  // even if someone adds `<a href onClick={mutate}>` — a write surface masquerading
  // as a link. Per user memory `feedback_modal_mode_suppression`, when locking a
  // component as nav-only we must enumerate EVERY interactive primitive: button +
  // anchor handlers + role="button" (tabIndex/onKeyDown patterns).
  it('renders anchors with no onClick (or any other handler) wired up', () => {
    renderStrip([
      { showId: 's1', showName: 'Spring Trial', kind: 'urgent', text: 'Item A', href: '/shows/s1' },
      { showId: 's2', showName: 'Fall Classic', kind: 'info', text: 'Item B', href: '/shows/s2' },
    ]);
    // Sanity: the Link mock fired once per item.
    expect(linkPropCaptures).toHaveLength(2);
    // Each captured Link must not carry a handler prop. onClick is the load-bearing
    // one (covers the leak shape), but we also block sibling handler shapes that
    // a future PR might reach for.
    const forbidden = ['onClick', 'onMouseDown', 'onMouseUp', 'onKeyDown', 'onKeyUp'];
    for (const props of linkPropCaptures) {
      for (const handler of forbidden) {
        expect(props[handler]).toBeUndefined();
      }
    }
  });

  it('renders no extra role="button" elements inside the attention item list', () => {
    renderStrip([
      { showId: 's1', showName: 'Spring Trial', kind: 'urgent', text: 'Item A', href: '/shows/s1' },
      { showId: 's2', showName: 'Fall Classic', kind: 'info', text: 'Item B', href: '/shows/s2' },
    ]);
    expect(screen.queryAllByRole('button')).toHaveLength(1);
  });

  it('hands a review item to the in-place card and keeps its link as the fallback (MYK9-2833)', () => {
    renderStrip([
      {
        showId: 'show-1',
        showName: 'Spring Classic',
        kind: 'info',
        text: '3 pending entries',
        href: '/shows/show-1/entries?attention=pending&mode=review',
        choice: 'review-entries',
      },
      { showId: 'show-1', kind: 'info', text: 'Draft', href: '/shows/show-1' },
    ]);
    const choice = screen.getByTestId('review-choice');
    expect(choice).toHaveAttribute('data-show-id', 'show-1');
    expect(choice).toHaveTextContent('3 pending entries');
    expect(screen.getAllByTestId('review-choice')).toHaveLength(1);
  });

  it('keeps the card mounted when the review count changes', () => {
    const item = (text: string) => ({
      showId: 'show-1',
      kind: 'info' as const,
      text,
      href: '/x',
      choice: 'review-entries' as const,
    });
    const view = renderStrip([item('3 pending entries')]);
    const before = screen.getByTestId('review-choice');
    view.rerender(
      <MemoryRouter>
        <AttentionNeededStrip items={[item('2 pending entries')]} />
      </MemoryRouter>
    );
    expect(screen.getByTestId('review-choice')).toBe(before);
  });

  it('keeps a review card on screen after its item leaves the list (Undo and email preview stay alive)', () => {
    const review = {
      showId: 'show-1',
      showName: 'Spring Classic',
      kind: 'info' as const,
      text: '1 pending entry',
      href: '/x',
      choice: 'review-entries' as const,
    };
    const view = renderStrip([review]);
    const before = screen.getByTestId('review-choice');
    view.rerender(
      <MemoryRouter>
        <AttentionNeededStrip items={[]} />
      </MemoryRouter>
    );
    expect(screen.getByTestId('review-choice')).toBe(before);
    // The retained card is not outstanding work, so the header does not count it.
    expect(screen.getByText(/^0 items need attention/)).toBeInTheDocument();
    expect(screen.getByTestId('review-choice')).toHaveAttribute('data-live', 'false');
  });

  it('separates today from coming up by more than color, with one filled action (MYK9-2971)', () => {
    const { container } = renderStrip([
      {
        showId: 's1',
        showName: 'Topeka',
        kind: 'urgent',
        tier: 'today',
        actionLabel: 'Open Show Desk',
        text: 'Happening today',
        href: '/shows/s1',
      },
      {
        showId: 's2',
        showName: 'Lawrence',
        kind: 'urgent',
        tier: 'soon',
        actionLabel: 'Review dates',
        text: 'Entries close in 5 days',
        href: '/shows/s2',
      },
      {
        showId: 's3',
        showName: 'Wichita',
        kind: 'info',
        tier: 'later',
        actionLabel: 'Review dates',
        text: 'Entries close in 12 days',
        href: '/shows/s3',
      },
    ]);
    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.getByText('Coming up')).toBeInTheDocument();
    // Weight differs: soon is semibold, later is muted regular.
    expect(screen.getByText('Entries close in 5 days')).toHaveClass('font-semibold');
    expect(screen.getByText('Entries close in 12 days')).not.toHaveClass('font-semibold');
    // Exactly one filled action, on the most urgent row.
    const filled = container.querySelectorAll('.bg-primary');
    expect(filled).toHaveLength(1);
    expect(filled[0]).toHaveTextContent('Open Show Desk');
    // Nothing in the strip is blocked, so nothing is red.
    expect(container.querySelector('[class*="destructive"]')).toBeNull();
  });

  it('fills the most urgent row whatever order the list arrives in, and the review card yields to it', () => {
    const soon: AttentionItem = {
      showId: 's2',
      showName: 'Lawrence',
      kind: 'urgent',
      tier: 'soon',
      actionLabel: 'Review dates',
      text: 'Entries close in 5 days',
      href: '/shows/s2',
    };
    const today: AttentionItem = {
      showId: 's1',
      showName: 'Topeka',
      kind: 'urgent',
      tier: 'today',
      actionLabel: 'Open Show Desk',
      text: 'Happening today',
      href: '/shows/s1',
    };
    const review: AttentionItem = {
      showId: 's3',
      kind: 'info',
      text: '2 pending entries',
      href: '/x',
      choice: 'review-entries',
    };
    const { container } = renderStrip([soon, review, today]);
    const filled = container.querySelectorAll('.bg-primary');
    expect(filled).toHaveLength(1);
    expect(filled[0]).toHaveTextContent('Open Show Desk');
    expect(screen.getByTestId('review-choice')).toHaveAttribute('data-fill-first', 'false');
  });

  it('lets the review card keep the fill when no row is due today or soon', () => {
    renderStrip([
      {
        showId: 's3',
        kind: 'info',
        text: '2 pending entries',
        href: '/x',
        choice: 'review-entries',
      },
    ]);
    expect(screen.getByTestId('review-choice')).toHaveAttribute('data-fill-first', 'true');
  });
});
