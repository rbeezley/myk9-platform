import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useRevealOnScroll } from '../useRevealOnScroll';

const observers: Array<{ node: Element | null; callback: IntersectionObserverCallback }> = [];

class FakeObserver {
  private entry: (typeof observers)[number];

  constructor(callback: IntersectionObserverCallback) {
    this.entry = { node: null, callback };
    observers.push(this.entry);
  }

  observe(node: Element) {
    this.entry.node = node;
  }

  disconnect() {
    this.entry.node = null;
  }
}

function scrollIntoView(node: Element) {
  act(() => {
    for (const { node: observed, callback } of observers) {
      if (observed !== node) continue;
      callback(
        [{ isIntersecting: true, target: node } as IntersectionObserverEntry],
        {} as IntersectionObserver
      );
    }
  });
}

function Section({ judges }: { judges: string[] }) {
  const { ref, revealed } = useRevealOnScroll<HTMLDivElement>();
  if (!judges.length) return null;
  return (
    <div ref={ref} data-testid="judges" className={revealed ? 'in' : ''}>
      {judges.join(', ')}
    </div>
  );
}

describe('useRevealOnScroll', () => {
  beforeEach(() => {
    observers.length = 0;
    vi.stubGlobal('IntersectionObserver', FakeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reveals a section whose data arrives after the first render', () => {
    const { rerender } = render(<Section judges={[]} />);
    rerender(<Section judges={['Pat Judge']} />);

    const node = screen.getByTestId('judges');
    scrollIntoView(node);

    expect(node).toHaveClass('in');
  });

  it('observes the new element when the section empties and fills again before reveal', () => {
    const { rerender } = render(<Section judges={['Pat Judge']} />);
    rerender(<Section judges={[]} />);
    rerender(<Section judges={['Sam Judge']} />);

    const node = screen.getByTestId('judges');
    scrollIntoView(node);

    expect(node).toHaveClass('in');
  });
});
