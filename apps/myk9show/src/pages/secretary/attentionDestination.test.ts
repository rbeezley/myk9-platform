import { describe, expect, it } from 'vitest';

import type { SecretaryCockpitAttention } from '@/features/show-map/cockpit/secretaryCockpitTypes';

import { attentionDestinationName } from './attentionDestination';

function item(overrides: Partial<SecretaryCockpitAttention>): SecretaryCockpitAttention {
  return { id: 'x', kind: 'preparation', label: 'x', reason: 'x', destination: null, ...overrides };
}

describe('attentionDestinationName', () => {
  it('uses the name the row gives for itself', () => {
    expect(
      attentionDestinationName(
        item({ destinationName: 'Finish', destination: { kind: 'href', href: '/shows/s/results' } })
      )
    ).toBe('Finish');
  });

  it.each([
    ['/shows/s/entries?tab=registrations', 'Entry Forms'],
    ['/shows/s/results#judge-days', 'Finish'],
    ['/shows/s/reports', 'Reports'],
    ['/shows/s/about#setup-publish', 'Details'],
    ['/shows/s', 'Show Desk'],
    ['/shows/s?focus=c1&day=2026-10-10', 'Show Desk'],
  ])('names %s as %s', (href, name) => {
    expect(attentionDestinationName(item({ destination: { kind: 'href', href } }))).toBe(name);
  });

  it('runs a class command on Show Desk', () => {
    expect(
      attentionDestinationName(
        item({ destination: { kind: 'command', commandId: 'open-schedule:class:c1' } })
      )
    ).toBe('Show Desk');
  });

  it('names nothing for a row that opens nothing', () => {
    expect(attentionDestinationName(item({}))).toBeNull();
  });
});
