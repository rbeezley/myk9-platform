/**
 * MYK9-3682: ASCA Advanced and Excellent give a maximum time and no minimum, stored as
 * min = 1. Every place that shows the range says "up to", never "0:01".
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { formatTimeLimit } from '@/hooks/queries/useClassRequirements';
import { MaxTimeQuickPicks } from './MaxTimeQuickPicks';
import { quickPickTimes } from './maxTimeInput';

describe('a ceiling-only max time', () => {
  it('reads as "Up to" in class requirements', () => {
    expect(formatTimeLimit(null, 1, 180)).toBe('Up to 3:00');
    expect(formatTimeLimit(null, 60, 180)).toBe('1:00–3:00');
  });

  it('offers quick picks up to the ceiling and names only the ceiling', () => {
    render(<MaxTimeQuickPicks low={1} high={180} onPick={() => undefined} />);
    expect(screen.getByText('Allowed: up to 3:00')).toBeInTheDocument();
    expect(quickPickTimes(1, 180)).toEqual([30, 60, 90, 120, 150, 180]);
  });
});
