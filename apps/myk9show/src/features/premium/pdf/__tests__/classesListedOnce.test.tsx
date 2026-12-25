// MYK9-3485: a trial with a judge grid lists its classes there and nowhere else in the inside pages; a trial
// without one keeps a single class list.
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { AKCPremiumTemplate } from '../AKCPremiumTemplate';
import { STYLE_TOKENS } from '../pdfStyles';
import type { GeneratedPremium, PremiumStyle } from '@/types/premium-types';
import { threeDayPremium } from '../../__tests__/fixtures/threeDayPremium';

const ALL_STYLES = Object.keys(STYLE_TOKENS) as PremiumStyle[];

function textOf(premium: GeneratedPremium): string {
  const view = render(<AKCPremiumTemplate premium={premium} />);
  const text = view.container.textContent ?? '';
  view.unmount();
  return text;
}

const count = (text: string, part: string) => text.split(part).length - 1;

describe('premium lists each class once', () => {
  it.each(ALL_STYLES)('%s prints a gridded trial in the grid alone', style => {
    const premium = threeDayPremium(style, 'AKC');
    const text = textOf(premium);
    expect(text).not.toContain('Container Novice A');
    expect(text).not.toContain('Interior Excellent');
    // The games class has no judge yet: once per day, under that day's grid.
    for (const trial of premium.trials) {
      expect(count(text, `Games ${trial.name}: To be announced`)).toBe(1);
    }
    expect(text).toContain('Alex Judgeone, Springfield, KS');
  });

  it.each(ALL_STYLES)('%s prints one class list when there is no grid', style => {
    const premium = threeDayPremium(style, 'AKC');
    premium.trials = [{ ...premium.trials[0]!, judges: [{ name: 'Only Judge' }] }];
    expect(count(textOf(premium), 'Container Novice A')).toBe(1);
  });
});
