import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { WizardStyleRow } from '../WizardStyleRow';
import { isStyleChosen } from '../isStyleChosen';
import type { PremiumStyle } from '@/types/premium-types';

const last = vi.hoisted(() => ({ current: 'headline' as PremiumStyle }));

vi.mock('../useLastPublishedStyle', () => ({
  useLastPublishedStyle: (_clubId: string, enabled: boolean) =>
    enabled ? last.current : undefined,
}));
vi.mock('../useShowScentWork', () => ({ isScentWork: () => false }));
vi.mock('../StyleRow', () => ({ StyleRow: () => <div /> }));

type Props = React.ComponentProps<typeof WizardStyleRow>;

function renderRow(show: Partial<Props['show']>) {
  const onUpdate = vi.fn();
  render(
    <WizardStyleRow show={{ ...show } as Props['show']} trialTypes={[]} onUpdate={onUpdate} />
  );
  return onUpdate;
}

describe('WizardStyleRow default style (MYK9-3405)', () => {
  beforeEach(() => {
    last.current = 'headline';
  });

  it('gives an untouched draft the style of the club’s last published show', () => {
    expect(renderRow({ style: 'monogram' })).toHaveBeenCalledWith({
      style: 'headline',
      styleInherited: true,
    });
  });

  it.each([
    ['an older draft with a chosen style', { style: 'poster' as const }],
    ['a picked default', { style: 'monogram' as const, styleInherited: false }],
  ])('keeps %s', (_, show) => {
    expect(renderRow(show)).not.toHaveBeenCalled();
  });

  it('counts a deliberately picked default as a choice a clone would lose', () => {
    expect(isStyleChosen({ style: 'monogram', styleInherited: false })).toBe(true);
    expect(isStyleChosen({ style: 'headline', styleInherited: true })).toBe(false);
  });
});
