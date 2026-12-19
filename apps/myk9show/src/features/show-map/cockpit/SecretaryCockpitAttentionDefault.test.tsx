import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import { SecretaryCockpit } from './SecretaryCockpit';
import { writeAttentionOpenChoice } from './attentionOpenChoice';
import type { SecretaryCockpitSnapshot } from './secretaryCockpitTypes';

// jsdom has no layout; a finished class's scores are not under test.
vi.mock('./FocusedClassResults', () => ({
  FocusedClassResults: () => <div data-testid="focused-class-results" />,
}));
vi.mock('@/hooks/useElementWidth', () => ({
  useElementWidth: () => ({ ref: { current: null }, width: null }),
}));

const snapshot: SecretaryCockpitSnapshot = {
  showId: 'show-1',
  timeZone: 'America/Chicago',
  registryId: 'AKC',
  now: new Date('2026-07-20T14:00:00.000Z'),
  printTrackingInUse: true,
  checklistInUse: true,
  trials: [{ id: 'trial-1', date: '2026-07-20', number: '1', order: 0 }],
  classes: [
    {
      id: 'class-1',
      trialId: 'trial-1',
      name: 'Container Novice',
      classOrder: 0,
      lifecycle: 'not-started',
      entryCount: 10,
      scoredCount: 0,
      actions: [],
      paperwork: [],
      entryRows: [],
      attention: [],
    },
  ],
};

describe('SecretaryCockpit attention default (MYK9-3074)', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  const strip = () => screen.getByRole('button', { name: /needs attention/i });
  const withAttention = (
    kinds: Array<'blocker' | 'administrative' | 'command-blocker' | 'prepare'>
  ): SecretaryCockpitSnapshot => ({
    ...snapshot,
    classes: [
      {
        ...snapshot.classes[0]!,
        attention: kinds.map((kind, index) => ({
          id: kind === 'prepare' ? `prepare:class-1:report-${index}` : `issue-${index + 1}`,
          kind:
            kind === 'administrative' || kind === 'prepare'
              ? ('administrative' as const)
              : ('blocker' as const),
          label: `Issue ${index + 1}`,
          reason: `Resolve issue ${index + 1}`,
          destination:
            kind === 'command-blocker'
              ? { kind: 'command' as const, commandId: `command-${index + 1}` }
              : { kind: 'href' as const, href: `/issues/${index + 1}` },
        })),
      },
    ],
  });

  it('starts open when the strip holds non-blocker work', () => {
    render(
      <SecretaryCockpit
        snapshot={withAttention(['blocker', 'administrative'])}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1/show-day' }
    );
    expect(strip()).toHaveAttribute('aria-expanded', 'true');
  });

  it('stays folded when it holds blockers only', () => {
    render(
      <SecretaryCockpit snapshot={withAttention(['blocker'])} canManageShow onCommand={vi.fn()} />,
      { initialRoute: '/shows/show-1/show-day' }
    );
    expect(strip()).toHaveAttribute('aria-expanded', 'false');
  });

  it('does not open for a "Prepare" sheet item, which loads as a placeholder', () => {
    const prepare = withAttention(['blocker', 'prepare']);
    render(<SecretaryCockpit snapshot={prepare} canManageShow onCommand={vi.fn()} />, {
      initialRoute: '/shows/show-1/show-day',
    });
    expect(strip()).toHaveAttribute('aria-expanded', 'false');
  });

  it('stays open once opened, after the last non-blocker clears', () => {
    const view = render(
      <SecretaryCockpit
        snapshot={withAttention(['blocker', 'administrative'])}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1/show-day' }
    );
    expect(strip()).toHaveAttribute('aria-expanded', 'true');

    // The last non-blocker clears: the strip is not folded out from under the secretary.
    view.rerender(
      <SecretaryCockpit snapshot={withAttention(['blocker'])} canManageShow onCommand={vi.fn()} />
    );
    expect(strip()).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens when non-blocker work arrives after the strip first showed blockers only', () => {
    const view = render(
      <SecretaryCockpit snapshot={withAttention(['blocker'])} canManageShow onCommand={vi.fn()} />,
      { initialRoute: '/shows/show-1/show-day' }
    );
    expect(strip()).toHaveAttribute('aria-expanded', 'false');

    view.rerender(
      <SecretaryCockpit
        snapshot={withAttention(['blocker', 'administrative'])}
        canManageShow
        onCommand={vi.fn()}
      />
    );
    expect(strip()).toHaveAttribute('aria-expanded', 'true');
  });

  it('names every blocker, link or command, in a folded strip', () => {
    render(
      <SecretaryCockpit
        snapshot={withAttention(['blocker', 'command-blocker'])}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1/show-day' }
    );
    const region = screen.getByRole('region', { name: /needs attention/i });
    expect(strip()).toHaveAttribute('aria-expanded', 'false');
    expect(within(region).getByRole('link', { name: /Issue 1/ })).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: /Issue 2/ })).toBeInTheDocument();
  });

  it("keeps the secretary's own fold over the default", () => {
    writeAttentionOpenChoice(false);
    render(
      <SecretaryCockpit
        snapshot={withAttention(['blocker', 'administrative'])}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1/show-day' }
    );
    expect(strip()).toHaveAttribute('aria-expanded', 'false');
  });
});
