import { screen } from '@testing-library/react';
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
  const withAttention = (kinds: Array<'blocker' | 'administrative'>): SecretaryCockpitSnapshot => ({
    ...snapshot,
    classes: [
      {
        ...snapshot.classes[0]!,
        attention: kinds.map((kind, index) => ({
          id: `issue-${index + 1}`,
          kind,
          label: `Issue ${index + 1}`,
          reason: `Resolve issue ${index + 1}`,
          destination: { kind: 'href' as const, href: `/issues/${index + 1}` },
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

  it('waits for the sources to settle, then decides once and keeps it', () => {
    const open = withAttention(['blocker', 'administrative']);
    const view = render(
      <SecretaryCockpit
        snapshot={withAttention(['blocker'])}
        attentionSettled={false}
        canManageShow
        onCommand={vi.fn()}
      />,
      { initialRoute: '/shows/show-1/show-day' }
    );
    expect(strip()).toHaveAttribute('aria-expanded', 'false');

    // Held entries and waitlist work arrive, then the sources settle.
    view.rerender(
      <SecretaryCockpit snapshot={open} attentionSettled canManageShow onCommand={vi.fn()} />
    );
    expect(strip()).toHaveAttribute('aria-expanded', 'true');

    // The last non-blocker clears: the strip is not folded out from under the secretary.
    view.rerender(
      <SecretaryCockpit
        snapshot={withAttention(['blocker'])}
        attentionSettled
        canManageShow
        onCommand={vi.fn()}
      />
    );
    expect(strip()).toHaveAttribute('aria-expanded', 'true');
  });

  it('leaves a folded strip showing blockers but not command pills', () => {
    render(
      <SecretaryCockpit snapshot={withAttention(['blocker'])} canManageShow onCommand={vi.fn()} />,
      { initialRoute: '/shows/show-1/show-day' }
    );
    expect(screen.queryByRole('button', { name: "Collect judge's initials" })).toBeNull();
    expect(screen.getAllByRole('link', { name: /Issue 1/ }).length).toBeGreaterThan(0);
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
