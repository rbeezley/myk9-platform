import { describe, it, expect, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { List, Settings, Users } from 'lucide-react';
import { StatusIcon } from '@/components/status';
import { render } from '@/test/utils/testUtils';

vi.mock('@/components/ui/tabs', () => import('./mockTabs'));

import { PrimaryTabs, TabsContent } from '../PrimaryTabs';
import type { PrimaryTabDef } from '../PrimaryTabs';

const tabsWithIcons: PrimaryTabDef[] = [
  { id: 'classes', label: 'Classes', icon: List, count: 5 },
  { id: 'entries', label: 'Entries', icon: Users, count: 12 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const tabsWithoutIcons: PrimaryTabDef[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'details', label: 'Details' },
];

describe('PrimaryTabs fit', () => {
  it('keeps every tab, with its count after its label in reading order', () => {
    render(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={vi.fn()} fit>
        <TabsContent value="classes">content</TabsContent>
      </PrimaryTabs>
    );

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map(tab => tab.textContent)).toEqual(['Classes5', 'Entries12', 'Settings']);
    // `fit` turns the scroller off and makes each tab an equal column BELOW lg only; from lg the
    // strip is the scrolling one, so enlarged text can never push a tab out of reach (the
    // rendered geometry is measured in the MYK9-1729 PR walk).
    const list = screen.getByRole('tablist');
    expect(list).not.toHaveClass('overflow-x-auto');
    expect(list).toHaveClass('lg:overflow-x-auto', 'lg:scroll-shadow-x', 'lg:hide-scrollbar');
    // Below lg every tab stretches to the strip's height, so the active underline lines up.
    expect(list).toHaveClass('items-stretch', 'lg:items-center');
    for (const tab of tabs) expect(tab).toHaveClass('flex-1', 'lg:flex-none', 'lg:min-w-max');
  });

  it('wraps a fit label only between words and never narrower than its longest word (MYK9-3310)', () => {
    render(
      <PrimaryTabs tabs={tabsWithoutIcons} value="overview" onValueChange={vi.fn()} fit>
        <TabsContent value="overview">content</TabsContent>
      </PrimaryTabs>
    );

    for (const tab of screen.getAllByRole('tab')) {
      // The tab keeps at least its longest word, so a narrow phone cannot split "Finish" in two.
      expect(tab).toHaveClass('min-w-min');
      expect(tab).not.toHaveClass('min-w-0');
      const label = within(tab).getByText(/^(Overview|Details)$/);
      expect(label).toHaveClass('whitespace-normal', '[overflow-wrap:normal]', 'hyphens-none');
      expect(label).not.toHaveClass('[overflow-wrap:anywhere]');
    }
  });

  // MYK9-3310 follow-up (owner, 2026-12-21): at 310-359px the six show labels filled the strip
  // and "Reports" met "Details"; `snug` shrinks the labels a step and puts the room between tabs.
  // Only the strip that asks for it: Club Details' fit strip keeps its equal columns.
  it('applies the snug 310-359px rules only when asked, and never below 310px', () => {
    const { rerender } = render(
      <PrimaryTabs tabs={tabsWithoutIcons} value="overview" onValueChange={vi.fn()} fit snug>
        <TabsContent value="overview">content</TabsContent>
      </PrimaryTabs>
    );
    // Every snug rule carries min-[310px], so the below-310 fallback is untouched.
    expect(screen.getByRole('tablist')).toHaveClass('max-[359px]:min-[310px]:justify-around');
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveClass(
        'max-[359px]:min-[310px]:flex-none',
        'max-[359px]:min-[310px]:w-min',
        'max-[359px]:min-[310px]:min-w-11'
      );
      expect(within(tab).getByText(/^(Overview|Details)$/)).toHaveClass(
        'max-[359px]:min-[310px]:text-[0.93em]'
      );
    }

    rerender(
      <PrimaryTabs tabs={tabsWithoutIcons} value="overview" onValueChange={vi.fn()} fit>
        <TabsContent value="overview">content</TabsContent>
      </PrimaryTabs>
    );
    expect(screen.getByRole('tablist')).not.toHaveClass('max-[359px]:min-[310px]:justify-around');
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).not.toHaveClass('max-[359px]:min-[310px]:flex-none');
      expect(within(tab).getByText(/^(Overview|Details)$/)).not.toHaveClass(
        'max-[359px]:min-[310px]:text-[0.93em]'
      );
    }
  });

  it('keeps the sideways-scrolling strip when fit is off', () => {
    render(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={vi.fn()}>
        <TabsContent value="classes">content</TabsContent>
      </PrimaryTabs>
    );

    expect(screen.getByRole('tablist')).toHaveClass('overflow-x-auto');
    for (const tab of screen.getAllByRole('tab')) expect(tab).not.toHaveClass('flex-1');
  });
});

describe('PrimaryTabs dense (MYK9-3145)', () => {
  it('tightens desktop padding so a long strip fits, and leaves the default roomy', () => {
    const { rerender } = render(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={vi.fn()} dense>
        <TabsContent value="classes">content</TabsContent>
      </PrimaryTabs>
    );
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveClass('sm:px-2.5');
      expect(tab).not.toHaveClass('sm:px-4');
    }
    rerender(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={vi.fn()}>
        <TabsContent value="classes">content</TabsContent>
      </PrimaryTabs>
    );
    for (const tab of screen.getAllByRole('tab')) expect(tab).toHaveClass('sm:px-4');
  });
});

describe('PrimaryTabs', () => {
  it('renders tabs with labels', () => {
    render(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={vi.fn()}>
        <TabsContent value="classes">Classes content</TabsContent>
      </PrimaryTabs>
    );

    expect(screen.getByText('Classes')).toBeInTheDocument();
    expect(screen.getByText('Entries')).toBeInTheDocument();
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  it('renders count badges when provided', () => {
    render(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={vi.fn()}>
        <TabsContent value="classes">content</TabsContent>
      </PrimaryTabs>
    );

    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
  });

  it('renders without badges when count prop is not provided', () => {
    render(
      <PrimaryTabs tabs={tabsWithoutIcons} value="overview" onValueChange={vi.fn()}>
        <TabsContent value="overview">content</TabsContent>
      </PrimaryTabs>
    );

    expect(screen.getByText('Overview')).toBeInTheDocument();
    expect(screen.getByText('Details')).toBeInTheDocument();
  });

  it('renders without icons when icon prop is not provided', () => {
    render(
      <PrimaryTabs tabs={tabsWithoutIcons} value="overview" onValueChange={vi.fn()}>
        <TabsContent value="overview">content</TabsContent>
      </PrimaryTabs>
    );

    const tabs = screen.getAllByRole('tab');
    tabs.forEach(tab => {
      expect(tab.querySelector('svg')).toBeNull();
    });
  });

  it('renders icons when provided', () => {
    render(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={vi.fn()}>
        <TabsContent value="classes">content</TabsContent>
      </PrimaryTabs>
    );

    const tabs = screen.getAllByRole('tab');
    tabs.forEach(tab => {
      expect(tab.querySelector('svg')).not.toBeNull();
    });
  });

  it('renders shared semantic icon elements', () => {
    render(
      <PrimaryTabs
        tabs={[
          {
            id: 'pending',
            label: 'Pending',
            icon: <StatusIcon family="entry" status="pending" size="sm" decorative />,
          },
        ]}
        value="pending"
        onValueChange={vi.fn()}
      />
    );

    expect(document.querySelector('[data-family="entry"][data-status="pending"]')).not.toBeNull();
  });

  it('has min-height of 48px on tab triggers (touch target)', () => {
    render(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={vi.fn()}>
        <TabsContent value="classes">content</TabsContent>
      </PrimaryTabs>
    );

    const tabs = screen.getAllByRole('tab');
    tabs.forEach(tab => {
      expect(tab.className).toContain('min-h-[48px]');
    });
  });

  it('has overflow-x-auto on the tab list container', () => {
    render(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={vi.fn()}>
        <TabsContent value="classes">content</TabsContent>
      </PrimaryTabs>
    );

    const tabList = screen.getByRole('tablist');
    expect(tabList.className).toContain('overflow-x-auto');
    expect(tabList.className).toContain('max-w-full');
  });

  it('keeps long labels in non-overlapping scrollable triggers', () => {
    render(
      <PrimaryTabs
        tabs={[
          { id: 'alerts', label: 'Alert Monitoring' },
          { id: 'sync', label: 'Sync Monitoring' },
          { id: 'performance', label: 'Performance Dashboard' },
        ]}
        value="alerts"
        onValueChange={vi.fn()}
      />
    );

    const tabs = screen.getAllByRole('tab');
    tabs.forEach(tab => {
      expect(tab.className).toContain('min-w-max');
      expect(tab.className).toContain('whitespace-nowrap');
    });
  });

  it('fires onValueChange when tab is clicked', async () => {
    const user = userEvent.setup();
    const handleChange = vi.fn();

    render(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={handleChange}>
        <TabsContent value="classes">content</TabsContent>
      </PrimaryTabs>
    );

    await user.click(screen.getByText('Entries'));
    expect(handleChange).toHaveBeenCalledWith('entries');
  });

  it('marks active tab with border-bottom styling', () => {
    render(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={vi.fn()}>
        <TabsContent value="classes">content</TabsContent>
      </PrimaryTabs>
    );

    const tabs = screen.getAllByRole('tab');
    tabs.forEach(tab => {
      expect(tab.className).toContain('border-b-2');
    });
  });

  it('sets count and alert badges to the 14px text-xs floor, never a sub-14px arbitrary size (MYK9-1391)', () => {
    render(
      <PrimaryTabs
        tabs={[
          { id: 'forms', label: 'Entry Forms', count: 7 },
          { id: 'results', label: 'Results', badge: 3 },
        ]}
        value="forms"
        onValueChange={vi.fn()}
      />
    );

    for (const digit of ['7', '3']) {
      const badge = screen.getByText(digit);
      expect(badge.className).toContain('text-xs');
      expect(badge.className).not.toContain('text-[10px]');
    }
  });

  it('renders children (TabsContent)', () => {
    render(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={vi.fn()}>
        <TabsContent value="classes">Classes panel content</TabsContent>
      </PrimaryTabs>
    );

    expect(screen.getByText('Classes panel content')).toBeInTheDocument();
  });
});

describe('PrimaryTabs fit on a phone (MYK9-2969)', () => {
  it('drops the icon and rides the count on the corner below sm, keeping every label', () => {
    const { container } = render(
      <PrimaryTabs tabs={tabsWithIcons} value="classes" onValueChange={vi.fn()} fit>
        <TabsContent value="classes">content</TabsContent>
      </PrimaryTabs>
    );
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map(tab => tab.textContent)).toEqual(['Classes5', 'Entries12', 'Settings']);
    for (const tab of tabs) expect(tab).toHaveClass('relative', 'max-sm:flex-[1_0_2.75rem]');
    for (const svg of container.querySelectorAll('[role="tab"] svg')) {
      expect(svg.parentElement).toHaveClass('max-sm:hidden');
    }
    expect(screen.getByText('5')).toHaveClass('max-sm:absolute');
  });
});
