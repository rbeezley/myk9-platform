import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Tabs } from '@/components/ui/tabs';
import { TabNavigation } from '../TabNavigation';

/**
 * 4.E — the green "complete" check reads as "this section is done". It must only
 * appear where "done" is meaningful: the required Essential tab, and a
 * registration the user has actually started and completed. The Optional tab
 * has no required fields and must never show a check (its old unconditional
 * "complete" check told novices they'd finished something they never touched).
 */
function renderTabs(props: React.ComponentProps<typeof TabNavigation>) {
  return render(
    <Tabs value="basic">
      <TabNavigation {...props} />
    </Tabs>
  );
}

// The green completion check is the only element styled text-emerald-500.
const checkCount = (container: HTMLElement) =>
  container.querySelectorAll('.text-emerald-500').length;

describe('TabNavigation completion indicators (4.E)', () => {
  it('labels the third tab "Optional details" and never checks it', () => {
    const { container } = renderTabs({
      isBasicValid: true,
      hasRegistrations: false,
      isRegistrationValid: true,
    });
    expect(screen.getByText('Optional details')).toBeInTheDocument();
    // Only the Essential tab is complete here → exactly one check.
    expect(checkCount(container)).toBe(1);
  });

  it('checks Essential when its required fields are valid', () => {
    const { container } = renderTabs({
      isBasicValid: true,
      hasRegistrations: false,
      isRegistrationValid: true,
    });
    expect(checkCount(container)).toBe(1);
  });

  it('does NOT check Essential when invalid', () => {
    const { container } = renderTabs({
      isBasicValid: false,
      hasRegistrations: false,
      isRegistrationValid: true,
    });
    expect(checkCount(container)).toBe(0);
  });

  it('does NOT check an untouched (empty) Registration tab', () => {
    // isRegistrationValid is true for an empty set, but "untouched" must not read
    // as "complete".
    const { container } = renderTabs({
      isBasicValid: false,
      hasRegistrations: false,
      isRegistrationValid: true,
    });
    expect(checkCount(container)).toBe(0);
  });

  it('checks Registration only once started AND valid', () => {
    const { container } = renderTabs({
      isBasicValid: false,
      hasRegistrations: true,
      isRegistrationValid: true,
    });
    expect(checkCount(container)).toBe(1);
  });

  it('does NOT check a started-but-incomplete Registration', () => {
    const { container } = renderTabs({
      isBasicValid: false,
      hasRegistrations: true,
      isRegistrationValid: false,
    });
    expect(checkCount(container)).toBe(0);
  });
});

/**
 * MYK9-1081: inside Quick Create's 375px slide-out the default strip overflowed
 * "Registration" and "Optional details" into their neighbours (measured in
 * Montserrat with Playwright; see the `compact` prop). Below `sm` the compact
 * strip drops the decorative icons and lets a label wrap; the panel variant
 * keeps its strip as it was.
 */
describe('TabNavigation compact (inline) strip', () => {
  const tabs = () => screen.getAllByRole('tab');
  const props = { isBasicValid: true, hasRegistrations: true, isRegistrationValid: true };

  it('lets labels wrap below sm and drops the decorative icons', () => {
    renderTabs({ ...props, compact: true });
    for (const tab of tabs()) {
      expect(tab).toHaveClass('whitespace-normal', 'px-0', 'text-xs', 'sm:px-4', 'sm:text-sm');
      expect(tab).not.toHaveClass('whitespace-nowrap', 'px-4');
    }
    // The completion checks still show: they carry meaning.
    expect(screen.getAllByRole('tab')[0]?.querySelectorAll('.text-emerald-500')).toHaveLength(1);
  });

  it('takes the completion check out of the row below sm so it cannot be squeezed away', () => {
    renderTabs({ ...props, compact: true });
    const check = screen.getAllByRole('tab')[0]?.querySelector('.text-emerald-500');
    expect(check).toHaveClass('absolute', 'sm:static');
    expect(screen.getAllByRole('tab')[0]).toHaveClass('relative');
  });

  it('leaves the default strip unchanged', () => {
    renderTabs(props);
    for (const tab of tabs()) expect(tab).toHaveClass('whitespace-nowrap', 'px-4');
  });
});

/**
 * MYK9-2993: the open tab is the underline and bold dark text, never the brand colour, and
 * red appears only for a real validation error, with a text alternative.
 */
describe('TabNavigation open tab and error cues (MYK9-2993)', () => {
  const base = { isBasicValid: false, hasRegistrations: false, isRegistrationValid: true };

  it('marks the open tab with an underline and weight, not a colour', () => {
    renderTabs(base);
    const open = screen.getByRole('tab', { name: 'Essential' });
    expect(open).toHaveClass('aria-selected:border-primary', 'aria-selected:font-bold');
    expect(open).toHaveClass('aria-selected:text-foreground');
    expect(open.className).not.toContain('text-primary');
  });

  it('is not red before any input, even with Essential incomplete', () => {
    renderTabs(base);
    for (const tab of screen.getAllByRole('tab')) expect(tab).not.toHaveClass('text-destructive');
  });

  it('turns Essential red with "needs attention" text only for a real error', () => {
    renderTabs({ ...base, basicHasError: true });
    const essential = screen.getByRole('tab', { name: /Essential/ });
    expect(essential).toHaveClass('text-destructive', 'aria-selected:text-destructive');
    expect(essential).toHaveTextContent('needs attention');
  });
});
