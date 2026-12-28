import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect } from 'vitest';
import {
  MyShowsSection,
  MyShowsSectionSkeleton,
  MY_SHOWS_SECTION_RESERVED_MIN_HEIGHT_PX,
} from '../MyShowsSection';
import { showFactory } from '@/test/utils/factories';

const FUTURE = new Date(Date.now() + 14 * 86_400_000).toISOString().split('T')[0];

function makeShow(id: string) {
  return showFactory.build({ id, name: `Show ${id}`, startDate: FUTURE, status: 'published' });
}

function renderSection(props: Partial<Parameters<typeof MyShowsSection>[0]> = {}) {
  return render(
    <MemoryRouter>
      <MyShowsSection phase="upcoming" title="Upcoming shows" shows={[makeShow('s1')]} {...props} />
    </MemoryRouter>
  );
}

describe('MyShowsSection', () => {
  it('renders null when shows array is empty', () => {
    const { container } = renderSection({ shows: [] });
    expect(container.firstChild).toBeNull();
  });

  it('renders the section title', () => {
    renderSection({ title: 'Upcoming shows' });
    expect(screen.getByText('Upcoming shows')).toBeInTheDocument();
  });

  it('renders subtitle when provided', () => {
    renderSection({ subtitle: 'Published and accepting entries' });
    expect(screen.getByText('Published and accepting entries')).toBeInTheDocument();
  });

  it('renders the show count as a badge inside the toggle button', () => {
    renderSection({ shows: [makeShow('a'), makeShow('b')] });

    const button = screen.getByRole('button', { name: /Upcoming shows/i });
    const badge = screen.getByTestId('my-shows-section-count-badge');

    expect(button).toContainElement(badge);
    expect(badge).toHaveTextContent('2 shows');
  });

  it('shows show cards by default when defaultCollapsed is false', () => {
    renderSection({ shows: [makeShow('s1')], defaultCollapsed: false });
    expect(screen.getByText('Show s1')).toBeInTheDocument();
  });

  it('hides show cards by default when defaultCollapsed is true', () => {
    renderSection({ shows: [makeShow('s1')], defaultCollapsed: true });
    expect(screen.queryByText('Show s1')).not.toBeInTheDocument();
  });

  it('toggles cards on header click', () => {
    renderSection({ shows: [makeShow('s1')], defaultCollapsed: true });
    expect(screen.queryByText('Show s1')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('Show s1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button'));
    expect(screen.queryByText('Show s1')).not.toBeInTheDocument();
  });

  it('renders multiple show cards', () => {
    renderSection({ shows: [makeShow('a'), makeShow('b'), makeShow('c')] });
    expect(screen.getByText('Show a')).toBeInTheDocument();
    expect(screen.getByText('Show b')).toBeInTheDocument();
    expect(screen.getByText('Show c')).toBeInTheDocument();
  });

  it('passes each today card its own class counts', () => {
    const a = showFactory.build({
      id: 'a',
      name: 'Show a',
      startDate: FUTURE,
      location: 'Ames, IA',
    });
    const b = showFactory.build({
      id: 'b',
      name: 'Show b',
      startDate: FUTURE,
      location: 'Omaha, NE',
    });
    renderSection({
      phase: 'today',
      shows: [a, b],
      classCountsByShow: new Map([
        ['a', { live: 2, notStarted: 3, closed: 4 }],
        ['b', null],
      ]),
    });
    expect(screen.getByText(/Ames, IA$/)).toBeInTheDocument();
    expect(screen.getByText(/Omaha, NE$/)).toBeInTheDocument();
    expect(screen.getByText('Classes: 2 running · 3 not started · 4 finished')).toBeInTheDocument();
    expect(screen.getAllByText(/running ·/)).toHaveLength(1);
  });

  it('toggle button has aria-expanded attribute', () => {
    renderSection({ defaultCollapsed: false });
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('MyShowsSectionSkeleton', () => {
  it('reserves min-height while loading to prevent CLS', () => {
    render(<MyShowsSectionSkeleton />);
    const skeleton = screen.getByTestId('my-shows-section-skeleton');
    expect(skeleton).toBeInTheDocument();
    expect((skeleton as HTMLElement).style.minHeight).toBe(
      `${MY_SHOWS_SECTION_RESERVED_MIN_HEIGHT_PX}px`
    );
    expect(skeleton).toHaveAttribute('aria-busy', 'true');
  });

  it('uses role="status" so aria-label is a permitted (non-prohibited) attr', () => {
    // Regression: a bare <div aria-label> has the implicit `generic` role,
    // which forbids naming attrs — axe flags it `aria-prohibited-attr`
    // (serious). role="status" makes the label valid and is the correct
    // loading-region semantics.
    render(<MyShowsSectionSkeleton />);
    const skeleton = screen.getByTestId('my-shows-section-skeleton');
    expect(skeleton).toHaveAttribute('role', 'status');
    expect(skeleton).toHaveAttribute('aria-label', 'Loading your shows');
  });

  it('does not render skeleton when loaded section is shown', () => {
    // The skeleton is only mounted by SecretaryDashboardPage when shows are
    // loading. Once the loaded MyShowsSection mounts, the skeleton is gone.
    render(
      <MemoryRouter>
        <MyShowsSection
          phase="upcoming"
          title="Upcoming shows"
          shows={[showFactory.build({ id: 's1', name: 'Show s1' })]}
        />
      </MemoryRouter>
    );
    expect(screen.queryByTestId('my-shows-section-skeleton')).not.toBeInTheDocument();
    expect(screen.getByText('Show s1')).toBeInTheDocument();
  });

  it("gives each card its own show's entry count, and none to a show without one", () => {
    renderSection({
      shows: [makeShow('a'), makeShow('b')],
      entryCountsByShow: new Map([['a', 5]]),
    });
    const lines = screen.getAllByTestId('show-card-entry-count');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveTextContent('5 entries');
  });
});

describe('MyShowsSection header touch target (MYK9-3320)', () => {
  it('is at least 44px tall (min-h-11) so Past shows is not a 26px strip', () => {
    renderSection({ title: 'Past shows' });
    expect(screen.getByRole('button', { name: /Past shows/ })).toHaveClass('min-h-11');
  });
});
