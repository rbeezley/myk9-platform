// MYK9-3488: every style names the confirmation number the same way, prints it once, and carries
// the same licensing lines.
import { describe, expect, it } from 'vitest';

import {
  buildConfirmationEmailData,
  type ConfirmationEntry,
  type ConfirmationShow,
  type ConfirmationTrial,
} from './entryConfirmations';
import { entry, show } from './entryConfirmationRunHarness';
import { EMAIL_STYLES } from './email-style-registry';
import { renderConfirmationEmail } from './renderConfirmationEmail';
import { getRegistry } from '../../../apps/myk9show/src/features/registries/lookup';

const NUMBER = 'MK9-000137';

function trial(id: string, name: string, eventNumber: string | null, order = 1): ConfirmationTrial {
  return {
    id,
    name,
    trial_number: null,
    display_order: order,
    date: '2030-06-01',
    timezone: 'America/Chicago',
    registry_id: 'AKC',
    event_number: eventNumber,
  };
}

function entriesFor(trials: ConfirmationTrial[]): ConfirmationEntry[] {
  return trials.map((t, i) => entry({ id: `entry-${i}`, trial_id: t.id }));
}

function dataFor(trials: ConfirmationTrial[], theShow: ConfirmationShow = show({ trials })) {
  return buildConfirmationEmailData({
    show: theShow,
    entries: entriesFor(trials),
    recipient: null,
    judgeByClass: new Map(),
    confirmationNumber: NUMBER,
    siteUrl: 'https://example.test',
  });
}

/** What the reader sees: tags, head and styles removed. */
function visibleText(html: string): string {
  return html
    .replace(/<head>[\s\S]*?<\/head>/i, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
}

function render(style: string, trials: ConfirmationTrial[]): string {
  const theShow = show({ trials, style, experience_published_style: style });
  return visibleText(renderConfirmationEmail(dataFor(trials, theShow), theShow));
}

const count = (text: string, part: string) => text.split(part).length - 1;

describe.each(EMAIL_STYLES)('confirmation wording, %s', style => {
  const trials = [
    trial('t1', 'Saturday T1', '2026000001', 1),
    trial('t2', 'Saturday T2', '2026000002', 2),
  ];

  it('names the confirmation number once, and never "Receipt" or "Entry №"', () => {
    const text = render(style, trials);
    expect(count(text, NUMBER)).toBe(1);
    expect(text).toMatch(new RegExp(`confirmation number (is )?${NUMBER}`, 'i'));
    expect(text).not.toMatch(/Receipt (#|№)?\s?MK9|Entry №/);
  });

  it('carries the registry licence line once and each trial’s own event number', () => {
    const text = render(style, trials);
    expect(count(text, getRegistry('AKC').licenseLanguage)).toBe(1);
    expect(text).toContain('Event number for Saturday T1: 2026000001');
    expect(text).toContain('Event number for Saturday T2: 2026000002');
  });

  it('prints no event number when none is saved', () => {
    const text = render(style, [trial('t1', 'Saturday T1', '  ')]);
    expect(text).not.toContain('Event number');
  });
});

describe('event number lines', () => {
  const lines = (trials: ConfirmationTrial[]) => dataFor(trials).licensingLines.slice(1);

  it('prints one bare line when every trial in the email has the same number', () => {
    expect(lines([trial('t1', 'A', '77', 1), trial('t2', 'B', '77', 2)])).toEqual([
      'Event number 77',
    ]);
  });

  it('names the trial when only some have a number', () => {
    expect(lines([trial('t1', 'A', '77', 1), trial('t2', 'B', null, 2)])).toEqual([
      'Event number for A: 77',
    ]);
  });

  it('adds the day when two trials share a name', () => {
    const second = { ...trial('t2', 'A', '78', 2), date: '2030-06-02' };
    expect(lines([trial('t1', 'A', '77', 1), second])).toEqual([
      'Event number for A, Sat 1 Jun: 77',
      'Event number for A, Sun 2 Jun: 78',
    ]);
  });
});
