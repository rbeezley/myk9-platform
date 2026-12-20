import { describe, expect, it } from 'vitest';
import { buildEntryStatusCard, type EntryStatusCardInput } from './entryStatusCardModel';

const TZ = 'America/Chicago';
const base: EntryStatusCardInput = {
  status: 'published',
  timeZone: TZ,
  now: new Date('2027-01-01T18:00:00Z'),
  entryOpenDate: '2027-01-05',
  entryOpenTime: '08:00',
  entryCloseDate: '2027-02-01',
  entryCloseTime: '23:59',
  steps: { state: 'ready', count: 0 },
};
const build = (over: Partial<EntryStatusCardInput>) => buildEntryStatusCard({ ...base, ...over });

describe('buildEntryStatusCard', () => {
  it('says nothing for a cancelled or completed show', () => {
    expect(build({ status: 'cancelled' })).toBeNull();
    expect(build({ status: 'completed' })).toBeNull();
  });

  it('asks for the dates when either is missing', () => {
    const card = build({ entryCloseDate: null });
    expect(card).toMatchObject({
      pill: 'Action needed',
      headline: 'Set when entries open and close',
      primary: { kind: 'edit-dates' },
    });
  });

  it('draft with a partial check: a floor of steps, and never "Ready to publish" (MYK9-3285)', () => {
    expect(
      build({ status: 'draft', steps: { state: 'ready', count: 2, partial: true } })
    ).toMatchObject({
      pill: 'Action needed',
      primary: { kind: 'finish-steps', count: 2, partial: true },
    });
    const none = build({ status: 'draft', steps: { state: 'ready', count: 0, partial: true } });
    expect(none).toMatchObject({ pill: 'Unable to check', primary: null });
  });

  it('draft with steps: counts them and points at the publish list', () => {
    const card = build({ status: 'draft', steps: { state: 'ready', count: 2 } });
    expect(card).toMatchObject({
      tone: 'warn',
      pill: 'Action needed',
      headline: 'Tuesday, January 5, 2027 at 8:00 AM CST',
      primary: { kind: 'finish-steps', count: 2 },
    });
    expect(card?.detail).toContain('Monday, February 1, 2027 at 11:59 PM CST');
  });

  it('draft with nothing blocking: ready to publish, no publish button of its own', () => {
    const card = build({ status: 'draft' });
    expect(card).toMatchObject({ pill: 'Ready to publish', primary: { kind: 'publish' } });
  });

  it('draft, opening passed, nothing outstanding: the main action is to publish', () => {
    const card = build({ status: 'draft', now: new Date('2027-01-05T15:00:00Z') });
    expect(card).toMatchObject({
      headline: 'Entries did not open as scheduled',
      primary: { kind: 'publish' },
    });
  });

  it('draft, opening passed, steps outstanding: the missed-opening alert', () => {
    const card = build({
      status: 'draft',
      now: new Date('2027-01-05T15:00:00Z'),
      steps: { state: 'ready', count: 2 },
    });
    expect(card).toMatchObject({
      headline: 'Entries did not open as scheduled',
      primary: { kind: 'finish-steps', count: 2 },
    });
    expect(card?.detail).toContain('2 issues are preventing exhibitors from entering.');
  });

  it('draft that cannot be checked never reads as ready', () => {
    expect(
      build({ status: 'draft', steps: { state: 'unavailable', offline: true } })
    ).toMatchObject({ pill: 'Unable to check', primary: null });
    expect(
      build({ status: 'draft', steps: { state: 'unavailable', offline: false } })
    ).toMatchObject({ pill: 'Unable to check', primary: { kind: 'retry' } });
  });

  it('published and scheduled: counts down and offers the link', () => {
    expect(build({})).toMatchObject({
      pill: 'Opens in 4 days',
      primary: null,
      secondary: [{ kind: 'copy-link' }, { kind: 'preview' }, { kind: 'edit-dates' }],
    });
  });

  it('published and open: keeps the closing date and Edit entry dates', () => {
    const card = build({ now: new Date('2027-01-20T18:00:00Z') });
    expect(card).toMatchObject({
      tone: 'ok',
      pill: 'Entries open',
      headline: 'Closes Monday, February 1, 2027 at 11:59 PM CST',
      detail: 'Closes in 13 days.',
    });
    expect(card?.primary).toBeNull();
    expect(card?.secondary).toEqual([
      { kind: 'copy-link' },
      { kind: 'preview' },
      { kind: 'edit-dates' },
    ]);
  });

  it('published and closed', () => {
    const card = build({ now: new Date('2027-02-05T18:00:00Z') });
    expect(card).toMatchObject({ pill: 'Entries closed', primary: { kind: 'late-entry' } });
    expect(card?.secondary).toEqual([{ kind: 'edit-dates', everyone: true }]);
  });
});
