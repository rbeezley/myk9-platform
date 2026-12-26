// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RecordAreaTimeButton } from './RecordAreaTimeButton';
import {
  ScoresheetTimerCard,
  timerPrimaryButtonClass,
  timerSecondaryButtonClass,
} from './ScoresheetTimerCard';

// MYK9-3611: jsdom has no layout, so these hold the rules that let the card
// stack on a phone with Extra Large text instead of overlapping or clipping.
describe('ScoresheetTimerCard with large text', () => {
  it('stacks the limit under the clock on phones, whatever its width', () => {
    render(
      <ScoresheetTimerCard clock="0:05.27" limit="Remaining: 2:54.72">
        <button type="button">Stop</button>
      </ScoresheetTimerCard>
    );
    const clockBlock = screen.getByText('0:05.27').parentElement as HTMLElement;
    const row = (clockBlock.parentElement as HTMLElement).className.split(' ');
    expect(clockBlock.className).not.toContain('min-w-0');
    expect(row).toContain('flex-col');
    // A content-sized wrap would move Stop between idle and running.
    expect(row).not.toContain('flex-wrap');
    // The controls row does wrap, with Reset staying on the right.
    expect(screen.getByText('Stop').parentElement).toHaveClass('flex-wrap');
    expect(timerSecondaryButtonClass.split(' ')).toContain('ml-auto');
  });

  // MYK9-3619: on phones the element row sits under Start/Stop, not above it.
  it('orders the element row after the controls on phones only', () => {
    render(
      <ScoresheetTimerCard clock="0:05.27" above={<span>Element Time</span>}>
        <button type="button">Stop</button>
      </ScoresheetTimerCard>
    );
    expect(screen.getByText('Element Time').parentElement).toHaveClass(
      'order-last',
      'mt-6',
      'sm:order-none'
    );
    expect(screen.getByTestId('scoresheet-timer-card')).toHaveClass('flex', 'flex-col', 'sm:block');
  });

  it('keeps timer button labels whole', () => {
    for (const className of [timerPrimaryButtonClass, timerSecondaryButtonClass]) {
      expect(className.split(' ')).not.toContain('min-w-0');
    }
    expect(timerPrimaryButtonClass.split(' ')).toContain('whitespace-normal');
  });

  it('shows the whole record-area label', () => {
    render(
      <RecordAreaTimeButton
        areaNames={['Interior', 'Exterior']}
        timedArea={1}
        isRunning={false}
        elapsedMs={6230}
        formatTime={() => '0:06.23'}
        onRecord={() => {}}
      />
    );
    expect(screen.getByText(/Record/).className).not.toContain('truncate');
    expect(screen.getByRole('button')).toHaveClass('h-auto', 'whitespace-normal');
  });
});
