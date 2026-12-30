import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TimerRemainingLine } from './CountdownTimerParts';

/** A clock standing at `elapsedMs`; the line under it only reads the elapsed time. */
function clockAt(elapsedMs: number) {
  return {
    subscribeTime: () => () => undefined,
    getTimeMs: () => elapsedMs,
    getMaxTimeMs: () => 180000,
    formatTime: (ms: number) => String(ms),
  };
}

function renderLine(elapsedMs: number, maxTimeSeconds: number, label?: string) {
  return render(
    <TimerRemainingLine
      stopwatch={clockAt(elapsedMs)}
      maxTimeSeconds={maxTimeSeconds}
      remainingText={ms => `left after ${ms}`}
      {...(label && { label })}
    />
  );
}

describe('TimerRemainingLine', () => {
  it('shows the remaining time once the clock has run', () => {
    renderLine(5000, 180);
    expect(screen.getByText('Remaining: left after 5000')).toBeInTheDocument();
  });

  it('names the element time on a two-clock sheet', () => {
    renderLine(5000, 180, 'Element remaining');
    expect(screen.getByText('Element remaining: left after 5000')).toBeInTheDocument();
  });

  it.each([
    ['the clock has not run', 0, 180],
    ['the class has no max time', 5000, 0],
  ])('holds its line blank when %s', (_case, elapsedMs, maxTimeSeconds) => {
    const { container } = renderLine(elapsedMs, maxTimeSeconds);
    expect(container.textContent).toBe('\u00a0');
  });
});
