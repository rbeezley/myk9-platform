import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { SidebarLayout } from '../SidebarLayout';

vi.mock('../useIsGuestLanding', () => ({ useIsGuestLanding: () => false }));

function renderLayout(sidebarWidth?: number | string) {
  render(
    <SidebarLayout sidebar={<nav aria-label="Main">rail</nav>} sidebarWidth={sidebarWidth}>
      <p>page</p>
    </SidebarLayout>
  );
  const sidebar = screen.getByRole('navigation', { name: 'Main' }).parentElement as HTMLElement;
  const main = screen.getByRole('main');
  return { sidebar, main };
}

// MYK9-3297: the desktop rail is a rem width so it grows with the reader's text size; the main
// column's left margin reads the same width, so the page never slides under a wider rail.
describe('SidebarLayout width', () => {
  it('passes a CSS length through to the sidebar and the main column offset', () => {
    const { sidebar, main } = renderLayout('6rem');
    expect(sidebar.style.width).toBe('6rem');
    expect(main.style.getPropertyValue('--sidebar-width')).toBe('6rem');
  });

  it('still reads a number as pixels', () => {
    const { sidebar, main } = renderLayout(240);
    expect(sidebar.style.width).toBe('240px');
    expect(main.style.getPropertyValue('--sidebar-width')).toBe('240px');
  });
});
