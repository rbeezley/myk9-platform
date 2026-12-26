import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ManualTimeField } from './ManualTimeField';

// jsdom has no layout engine, so the 360 px geometry itself (input 182 px of usable text width
// at 360, 212 at 390, 252 at 430, no sideways scroll) was measured in Chromium against the real
// Tailwind build; these tests pin the behavior that layout must keep reachable (MYK9-2714).
describe('ManualTimeField', () => {
  it('shows the typed time, and keeps Clear and Use max time working on a labelled row', () => {
    const onChange = vi.fn();
    const onUseMax = vi.fn();
    render(
      <ManualTimeField
        label="Area 1"
        inputId="area-1-time"
        value="0:03.28"
        onChange={onChange}
        ariaLabel="Area 1 time"
        maxLabel="3:00"
        onUseMax={onUseMax}
      />
    );
    expect(screen.getByLabelText('Area 1')).toHaveValue('0:03.28');
    expect(screen.getByText('Max: 3:00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Use max time for Area 1' }));
    expect(onUseMax).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Clear Area 1 time' }));
    expect(onChange).toHaveBeenCalledWith('', expect.anything());
  });

  it('keeps Tab order input, Clear, Use max time (visual order below sm)', () => {
    render(
      <ManualTimeField
        label="Area 1"
        inputId="area-1-time"
        value="0:03.28"
        onChange={vi.fn()}
        ariaLabel="Area 1 time"
        maxLabel="3:00"
        onUseMax={vi.fn()}
      />
    );
    const names = [...document.querySelectorAll('input, button')].map(
      el => el.getAttribute('aria-label') ?? el.textContent
    );
    expect(names).toEqual(['Area 1 time', 'Clear Area 1 time', 'Use max time for Area 1']);
    // DOM order is Tab order; it matches what the eye sees only while no interactive control (or a
    // wrapper of one) is moved with CSS `order`. Only the label and Max text may be reordered.
    for (const control of document.querySelectorAll('input, button')) {
      for (let el: Element | null = control; el && el !== document.body; el = el.parentElement) {
        expect([...el.classList].filter(c => /(^|:)order-/.test(c))).toEqual([]);
      }
    }
  });

  it('names each area button by its area, and each acts on that area only (MYK9-3599)', () => {
    const onUseMax = [vi.fn(), vi.fn(), vi.fn()];
    render(
      <>
        {onUseMax.map((useMax, i) => (
          <ManualTimeField
            key={i}
            label={`Area ${i + 1}`}
            inputId={`area-${i + 1}-time`}
            value=""
            onChange={vi.fn()}
            ariaLabel={`Area ${i + 1} time`}
            onUseMax={useMax}
          />
        ))}
      </>
    );
    const second = screen.getByRole('button', { name: 'Use max time for Area 2' });
    expect(second).toHaveTextContent(/^Use max time$/);
    fireEvent.click(second);
    expect(onUseMax.map(fn => fn.mock.calls.length)).toEqual([0, 1, 0]);
  });

  it('renders the same controls without a label (single area)', () => {
    render(
      <ManualTimeField
        value=""
        onChange={vi.fn()}
        ariaLabel="Recorded time"
        maxLabel="Not set"
        onUseMax={vi.fn()}
      />
    );
    expect(screen.getByLabelText('Recorded time')).toBeInTheDocument();
    expect(screen.getByText('Max: Not set')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use max time' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Clear/ })).toBeNull();
  });
});
