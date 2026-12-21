import { describe, expect, it } from 'vitest';
import type { Show } from '@/types/show-types';
import {
  buildCloneSettingsCopy,
  buildCloneSnapshot,
  cloneKeepsVenue,
  type CloneSettingsSource,
} from './cloneFromShow';

const show = (overrides: Partial<Show> = {}) =>
  ({
    id: 'show-1',
    name: 'Heartland',
    organization: 'AKC',
    location: 'Heartland Park\n100 Main St',
    clubId: 'club-1',
    preEntryFee: '30',
    dayOfShowFee: '35',
    assignedJudges: [],
    ...overrides,
  }) as unknown as Show;

const snapshotOf = (overrides: Partial<Show>) =>
  buildCloneSnapshot({ show: show(overrides), sourceTrials: [], people: [], templates: [] });

const source = (overrides: Partial<CloneSettingsSource> = {}): CloneSettingsSource => ({
  club_id: 'club-1',
  location: 'Heartland Park\n100 Main St',
  venue_wifi_network: 'ParkGuest',
  venue_wifi_password: 'dogs2026',
  withdrawal_retention_type: 'flat',
  withdrawal_retention_value: 500,
  withdrawal_policy_notes: 'Vet note required',
  withdrawal_policy_text: 'Our policy.',
  accepts_day_of_entries: true,
  allow_class_changes_after_close: false,
  allow_same_day_move_ups: true,
  uses_device_scoring: true,
  uses_paper_packet: false,
  uses_volunteers: false,
  ...overrides,
});

const sameVenue = { clubId: 'club-1', location: 'Heartland Park\n100 Main St' };

describe('buildCloneSnapshot venue pin (MYK9-3271)', () => {
  it('carries the source pin with its venue', () => {
    const snapshot = snapshotOf({ latitude: 36.1, longitude: -95.9 });
    expect(snapshot.show.latitude).toBe(36.1);
    expect(snapshot.show.longitude).toBe(-95.9);
  });

  it('carries no pin when the source has none, or has no venue for it to mark', () => {
    expect(snapshotOf({}).show.latitude).toBeNull();
    const noVenue = snapshotOf({ location: ' ', latitude: 36.1, longitude: -95.9 });
    expect(noVenue.show.latitude).toBeNull();
    expect(noVenue.show.longitude).toBeNull();
  });
});

describe('cloneKeepsVenue', () => {
  it('matches the same club and venue, ignoring case and runs of spaces', () => {
    expect(
      cloneKeepsVenue(source(), { clubId: 'club-1', location: ' heartland park\n100  main st ' })
    ).toBe(true);
  });

  it('is false for another club, another venue, or no venue', () => {
    expect(cloneKeepsVenue(source(), { ...sameVenue, clubId: 'club-2' })).toBe(false);
    expect(cloneKeepsVenue(source(), { ...sameVenue, location: 'Tulsa Fairgrounds' })).toBe(false);
    expect(cloneKeepsVenue(source({ location: null }), { ...sameVenue, location: '' })).toBe(false);
  });
});

describe('buildCloneSettingsCopy (MYK9-3271)', () => {
  it('copies Wi-Fi, withdrawal policy and the switches, leaving day-of entries for its own write', () => {
    const copy = buildCloneSettingsCopy(
      source(),
      { self_checkin_enabled: false, results_private: true },
      sameVenue
    );
    expect(copy.showUpdate).toEqual({
      venue_wifi_network: 'ParkGuest',
      venue_wifi_password: 'dogs2026',
      withdrawal_retention_type: 'flat',
      withdrawal_retention_value: 500,
      withdrawal_policy_notes: 'Vet note required',
      withdrawal_policy_text: 'Our policy.',
      allow_class_changes_after_close: false,
      allow_same_day_move_ups: true,
      uses_device_scoring: true,
      uses_paper_packet: false,
      uses_volunteers: false,
    });
    expect(copy.acceptsDayOfEntries).toBe(true);
    expect(copy.visibility).toEqual({ self_checkin_enabled: false, results_private: true });
  });

  it('never copies a date: no cutoff or early-discount column is written', () => {
    const copy = buildCloneSettingsCopy(source(), null, sameVenue);
    expect(Object.keys(copy.showUpdate).some(key => /date|ends_on/.test(key))).toBe(false);
    expect(copy.visibility).toBeNull();
  });

  it("leaves another club's show on its own club's withdrawal policy, and never copies the own-premium switch", () => {
    const copy = buildCloneSettingsCopy(source(), null, { ...sameVenue, clubId: 'club-2' });
    expect(Object.keys(copy.showUpdate).some(key => key.startsWith('withdrawal_'))).toBe(false);
    expect(copy.showUpdate.venue_wifi_network).toBeNull();
    expect('publishes_own_premium' in copy.showUpdate).toBe(false);
  });

  it('leaves the Wi-Fi blank when the new show moved venue', () => {
    const copy = buildCloneSettingsCopy(source(), null, { ...sameVenue, location: 'Elsewhere' });
    expect(copy.showUpdate.venue_wifi_network).toBeNull();
    expect(copy.showUpdate.venue_wifi_password).toBeNull();
    expect(copy.showUpdate.withdrawal_policy_text).toBe('Our policy.');
  });
});
