/** MYK9-3403: the print-friendly Banner premium paints no tinted fills. */
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { AKCPremiumTemplate } from '../pdf/AKCPremiumTemplate';
import { generatedPremium } from './fixtures/generatedPremium';

vi.mock('@react-pdf/renderer', () => {
  const el = ({ children, style }: { children?: ReactNode; style?: unknown }) => (
    <div data-style={JSON.stringify(style ?? {})}>{children}</div>
  );
  return {
    Document: el,
    Page: el,
    View: el,
    Text: el,
    Link: el,
    Image: () => null,
    Svg: el,
    Path: () => null,
    Rect: () => null,
    Line: () => null,
    Circle: () => null,
    StyleSheet: { create: (s: unknown) => s },
    Font: { register: vi.fn(), registerHyphenationCallback: vi.fn() },
  };
});

const fills = (inkSaver: boolean) => {
  const data = { ...generatedPremium(), style: 'banner' as const };
  const { container } = render(<AKCPremiumTemplate premium={data} inkSaver={inkSaver} />);
  return container.innerHTML.toLowerCase();
};

describe('Banner premium fills', () => {
  it('tints the entry line and fee boxes in color', () => {
    expect(fills(false)).toContain('#f0eeea');
  });

  it('leaves them unfilled when printing friendly', () => {
    expect(fills(true)).not.toContain('#f0eeea');
  });
});
