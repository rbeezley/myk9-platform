/**
 * MYK9-2565: the Edit show form opens from the show read by getShowById (replicated row ->
 * mapReplicatedShowToDbRow -> mapDatabaseToShow -> showToFormData). A saved value the replicated
 * row holds must survive that path, and an unchanged save must not write any of it back.
 */
import { describe, expect, it } from 'vitest';
import { mapDatabaseToShow, mapReplicatedShowToDbRow } from '@/services/mappers/showMappers';
import { replicatedToShow } from '@/store/showStore';
import type { ReplicatedShow } from '@/services/replication/replicatedShowTypes';
import {
  changedShowSaveData,
  formDataToShowSaveData,
  showToFormData,
} from '@/components/panels/edit/ShowEditPanel.helpers';

const REPLICATED: ReplicatedShow = {
  id: 'show-1',
  name: 'Fall Trial',
  organization: 'AKC',
  startDate: '2026-11-07',
  endDate: '2026-11-08',
};

const rowOf = (extra: Partial<ReplicatedShow>) =>
  mapReplicatedShowToDbRow({ ...REPLICATED, ...extra });
const showOf = (extra: Partial<ReplicatedShow>) =>
  mapDatabaseToShow(rowOf(extra) as Parameters<typeof mapDatabaseToShow>[0]);

describe('saved show values reach the Edit show form (MYK9-2565)', () => {
  it('starting armband number', () => {
    expect(rowOf({ startingArmbandNumber: 250 }).starting_armband_number).toBe(250);
    expect(showToFormData(showOf({ startingArmbandNumber: 250 })).startingArmbandNumber).toBe(250);
  });

  it('starting armband number still defaults to 100 when the row has none', () => {
    expect(showToFormData(showOf({})).startingArmbandNumber).toBe(100);
  });

  it('map pin', () => {
    const row = rowOf({ latitude: 35.4676, longitude: -97.5164 });
    expect(row.latitude).toBe(35.4676);
    expect(row.longitude).toBe(-97.5164);
    const show = showOf({ latitude: 35.4676, longitude: -97.5164 });
    expect(show.latitude).toBe(35.4676);
    expect(show.longitude).toBe(-97.5164);
  });

  it('judge-day capacity', () => {
    expect(rowOf({ defaultJudgeDayCapacity: 90 }).default_judge_day_capacity).toBe(90);
  });

  it('wait list switches', () => {
    const row = rowOf({
      allowsWaitlist: true,
      allowsClassChangesAfterClose: true,
      allowsSameDayMoveUps: false,
      acceptsDayOfEntries: true,
    });
    expect(row.allow_waitlist).toBe(true);
    expect(row.allow_class_changes_after_close).toBe(true);
    expect(row.allow_same_day_move_ups).toBe(false);
    expect(row.accepts_day_of_entries).toBe(true);
    // And on to the Show the flyer, the wizard and the cards read (agy review of PR 5283).
    expect(showOf({ acceptsDayOfEntries: true }).acceptsDayOfEntries).toBe(true);
    expect(replicatedToShow({ ...REPLICATED, acceptsDayOfEntries: true }).acceptsDayOfEntries).toBe(
      true
    );
  });

  it('early-entry discount end date reaches the Show registration prices from (MYK9-3098)', () => {
    expect(rowOf({ earlyDiscountEndsOn: '2027-03-01' }).early_discount_ends_on).toBe('2027-03-01');
    expect(showOf({ earlyDiscountEndsOn: '2027-03-01' }).earlyDiscountEndsOn).toBe('2027-03-01');
    expect(
      replicatedToShow({ ...REPLICATED, earlyDiscountEndsOn: '2027-03-01' }).earlyDiscountEndsOn
    ).toBe('2027-03-01');
  });
});

describe('saving the form unchanged writes nothing back (MYK9-2565)', () => {
  const saved: Partial<ReplicatedShow> = {
    startingArmbandNumber: 250,
    latitude: 35.4676,
    longitude: -97.5164,
    defaultJudgeDayCapacity: 90,
    allowsWaitlist: true,
    allowsClassChangesAfterClose: true,
    allowsSameDayMoveUps: true,
    acceptsDayOfEntries: false,
    earlyDiscountEndsOn: null,
  };

  it('sends no armband number, pin, capacity or settings-card switch', () => {
    const opened = showToFormData(showOf(saved));
    const changes = changedShowSaveData(opened, showToFormData(showOf(saved))) as Record<
      string,
      unknown
    >;
    expect(changes).toEqual({ assignedJudges: [] });
  });

  it('keeps the card-owned switches out of every save, changed or not', () => {
    const sent = formDataToShowSaveData(showToFormData(showOf(saved))) as Record<string, unknown>;
    for (const key of [
      'allowsWaitlist',
      'allowsClassChangesAfterClose',
      'allowsSameDayMoveUps',
      'acceptsDayOfEntries',
      'earlyDiscountEndsOn',
      'defaultJudgeDayCapacity',
    ]) {
      expect(sent).not.toHaveProperty(key);
    }
    expect(sent.startingArmbandNumber).toBe(250);
  });
});
