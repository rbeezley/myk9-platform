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
  it('lets the limit drop under the clock and never shrinks the clock', () => {
    render(
      <ScoresheetTimerCard clock="0:05.27" limit="Remaining: 2:54.72">
        <button type="button">Resume</button>
      </ScoresheetTimerCard>
    );
    const clockBlock = screen.getByText('0:05.27').parentElement as HTMLElement;
    expect(clockBlock.className).not.toContain('min-w-0');
    expect(clockBlock.parentElement?.className).toContain('flex-wrap');
    expect(screen.getByText('Resume').parentElement?.className).toContain('flex-wrap');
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
  });
});
