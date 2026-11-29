import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import { PageTransition } from '../PageTransition';

function setReducedMotion(reduced: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: reduced && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

function renderPage() {
  return render(
    <MemoryRouter>
      <PageTransition>
        <p>page body</p>
      </PageTransition>
    </MemoryRouter>
  );
}

describe('PageTransition', () => {
  beforeEach(() => {
    setReducedMotion(false);
  });

  it('wraps the page in the CSS fade and slide-up by default', () => {
    renderPage();
    const wrapper = screen.getByText('page body').parentElement;
    expect(wrapper).toHaveClass('w-full', 'animate-in', 'fade-in', 'slide-in-from-bottom-2');
  });

  it('renders the page with no wrapper and no animation under reduced motion', () => {
    setReducedMotion(true);
    const { container } = renderPage();
    expect(container.firstElementChild).toBe(screen.getByText('page body'));
    expect(container.querySelector('.animate-in')).toBeNull();
  });
});
