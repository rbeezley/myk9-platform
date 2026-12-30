import type { JudgeDayCapacity } from '@/types/waitlist-types';
import { isOfferedWaitlistEntry, isQueuedWaitlistEntry } from '@/utils/waitlistCountSelectors';
import type { WaitingList } from './types';

/** The class facts the calculation reads (`ClassWithWaitlistCount` satisfies it). */
export interface WaitlistSpotClass {
  id: string;
  name: string;
  trialId?: string | undefined;
  trialName?: string | null | undefined;
  /** The trial's own limit (MYK9-3672); null or 0 means none. */
  trialMaxEntries?: number | null | undefined;
  /** The class's own limit; null or 0 means none. */
  maxEntries: number | null | undefined;
  /** Entries holding a seat (`countSeatHoldingEntries`), a pending-payment offer included. */
  seatHoldingCount: number;
}

/** The waitlist row facts the calculation reads. */
export interface WaitlistSpotEntry {
  id: string;
  classId: string;
  dogId: string;
  status: string | null | undefined;
  position: number;
  createdAt?: string | null | undefined;
  offerExpiresAt?: string | null | undefined;
  joinedVia?: 'online' | 'mail_in' | null | undefined;
}

/** Why a class has, or has no, spot to offer. */
export type ClassSpotReason =
  | 'open'
  | 'no-one-waiting'
  | 'class-full'
  | 'trial-full'
  | 'judge-day-full'
  /** Dogs are waiting but the server's judge-day or trial figures are not loaded (offline). */
  | 'limits-unknown'
  /** Every free spot already has a dog offered it; nothing left to offer. */
  | 'offers-cover-spots';

export interface ClassSpotState {
  classId: string;
  className: string;
  /** The trial the class belongs to; shows repeat a class across trials. */
  trialId: string | null;
  reason: ClassSpotReason;
  /** Spots a secretary could offer now: the smallest of the limits' room. 0 unless `open`. */
  spotsOpen: number;
  /** Dogs waiting, in join order. */
  queued: WaitlistSpotEntry[];
  /**
   * The first queued dog with no open offer who can take the spot; null when none. When only
   * spots held for mail-ins are left, that is the first mailed dog, whoever is ahead of it.
   */
  nextInLine: WaitlistSpotEntry | null;
  /** The judge's day has no online room, so only a mailed dog can be offered (MYK9-3805). */
  mailInOnly: boolean;
  openOffers: WaitlistSpotEntry[];
  /** Names the limit in the way, in the secretary's words; null when `open` or nobody waits. */
  explanation: string | null;
}

export interface WaitlistSpots extends WaitingList<ClassSpotState> {
  /** Every class that has dogs waiting or an open offer, whether or not it has a spot. */
  classes: ClassSpotState[];
  /**
   * True when the judge-day figures are not loaded (or any class could not be decided without
   * them). `count` is 0 then, but that is "not known", not "no spot": callers must not show a
   * zero when `unknown` is true.
   */
  unknown: boolean;
}

function weekdayOf(showDate: string): string {
  const date = new Date(`${showDate.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? showDate
    : date.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
}

const isQueued = (entry: WaitlistSpotEntry) =>
  isQueuedWaitlistEntry({ status: entry.status ?? null });
const isOffered = (entry: WaitlistSpotEntry) =>
  isOfferedWaitlistEntry({ status: entry.status ?? null });

function byJoinOrder(a: WaitlistSpotEntry, b: WaitlistSpotEntry): number {
  return a.position - b.position || (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
}

/**
 * Classes with a spot a secretary can offer, and a dog waiting to take it ("a spot is open").
 *
 * A spot is open only when EVERY limit has room: the class's own limit (rare), its trial's
 * (counted over the trial's classes in `classes`, so pass the whole show's) and the judge's limit
 * for the day. The trial's room is the server's too (`trialSpotsLeft`, every cart hold counted), and
 * `null` means not loaded. Judge-day room is the server's own answer (`judgeDays`, from
 * `get_show_judge_day_capacity_for_manager`, which wraps `get_judge_day_capacity_live`); it is
 * never recomputed from entries here. `judgeDays: null` means that answer is not loaded.
 *
 * Judge-day room depends on the dog (MYK9-3805, the rule `promote_waitlist_entry_internal`
 * applies): an online dog needs online room, a mailed dog only needs the day not to be full, so
 * it may take a spot held for mail-ins. When the day has no online room, the first mailed dog is
 * next in line and online dogs ahead keep their places (owner decision, 2026-12-30).
 *
 * An offer holds its seat from the moment it is made: it creates a pending-payment entry that the
 * server counts toward both limits (`promote_waitlist_entry_internal`), so `seatHoldingCount` and
 * the judge-day figures already include open offers. They are not subtracted again; an offer only
 * decides the reason ("offers-cover-spots") and which dog is next in line.
 */
export function findOpenWaitlistSpots(input: {
  classes: readonly WaitlistSpotClass[];
  waitlist: readonly WaitlistSpotEntry[];
  judgeDays: readonly JudgeDayCapacity[] | null;
  /** Spots left by trial id, limited trials only (`useTrialCapacity`). */
  trialSpotsLeft: ReadonlyMap<string, number> | null;
}): WaitlistSpots {
  const states: ClassSpotState[] = [];
  const seatsByTrial = new Map<string, number>();
  for (const cls of input.classes) {
    if (!cls.trialId) continue;
    seatsByTrial.set(cls.trialId, (seatsByTrial.get(cls.trialId) ?? 0) + cls.seatHoldingCount);
  }
  for (const cls of input.classes) {
    const rows = input.waitlist.filter(entry => entry.classId === cls.id);
    const queued = rows.filter(isQueued).sort(byJoinOrder);
    const openOffers = rows.filter(isOffered);
    if (queued.length === 0 && openOffers.length === 0) continue;

    const offeredDogs = new Set(openOffers.map(offer => offer.dogId));
    const unoffered = queued.filter(entry => !offeredDogs.has(entry.dogId));
    const classJudgeDays = (input.judgeDays ?? []).filter(day => day.classIds.includes(cls.id));
    const onlineFull = classJudgeDays.some(day => day.availableSpots <= 0);
    const mailed = onlineFull ? unoffered.find(entry => entry.joinedVia === 'mail_in') : undefined;
    const nextInLine = mailed ?? unoffered[0] ?? null;
    const dayRoom = (day: JudgeDayCapacity) =>
      mailed ? day.capacity - day.confirmedCount : day.availableSpots;
    const base = {
      classId: cls.id,
      className: cls.name,
      trialId: cls.trialId ?? null,
      queued,
      nextInLine,
      mailInOnly: Boolean(mailed),
      openOffers,
    };

    const classRoom = cls.maxEntries
      ? Math.max(0, cls.maxEntries - cls.seatHoldingCount)
      : Number.POSITIVE_INFINITY;
    const fullDay = classJudgeDays.find(day => dayRoom(day) <= 0);
    const judgeRoom = classJudgeDays.length
      ? Math.min(...classJudgeDays.map(day => Math.max(0, dayRoom(day))))
      : Number.POSITIVE_INFINITY;

    const trialLimited = Boolean(cls.trialMaxEntries && cls.trialId);
    const trialSpots = input.trialSpotsLeft?.get(cls.trialId ?? '');
    const trialUnknown = trialLimited && trialSpots === undefined;
    // The device's own count can be below zero (over the limit), which the server's never is.
    const rawTrialRoom = trialLimited
      ? Math.min(cls.trialMaxEntries! - (seatsByTrial.get(cls.trialId!) ?? 0), trialSpots ?? 0)
      : Number.POSITIVE_INFINITY;
    const trialRoom = Math.max(0, rawTrialRoom);

    const held = openOffers.length;
    // Raw (unclamped) room per limit, to ask of each limit that blocks: would it have room if the
    // open offers were not holding their seats? If a blocking limit stays full without them,
    // accepted dogs fill it and the offers do not account for it.
    const rawClassRoom = cls.maxEntries
      ? cls.maxEntries - cls.seatHoldingCount
      : Number.POSITIVE_INFINITY;
    const rawJudgeRoom = classJudgeDays.length
      ? Math.min(...classJudgeDays.map(dayRoom))
      : Number.POSITIVE_INFINITY;
    const offersHoldTheSpots =
      held > 0 &&
      (classRoom > 0 || rawClassRoom + held > 0) &&
      (trialRoom > 0 || rawTrialRoom + held > 0) &&
      (judgeRoom > 0 || rawJudgeRoom + held > 0);

    let state: ClassSpotState;
    if (!nextInLine) {
      state = { ...base, reason: 'no-one-waiting', spotsOpen: 0, explanation: null };
    } else if (input.judgeDays === null || trialUnknown) {
      state = { ...base, reason: 'limits-unknown', spotsOpen: 0, explanation: null };
    } else if (Math.min(classRoom, trialRoom, judgeRoom) === 0 && offersHoldTheSpots) {
      state = {
        ...base,
        reason: 'offers-cover-spots',
        spotsOpen: 0,
        explanation: `${cls.name}: every open spot has been offered. Nothing left to offer.`,
      };
    } else if (judgeRoom === 0 && fullDay) {
      const day = weekdayOf(fullDay.showDate);
      state = {
        ...base,
        reason: 'judge-day-full',
        spotsOpen: 0,
        explanation:
          classRoom > 0
            ? `${cls.name} has room, but ${fullDay.judgeName}'s ${day} is full.`
            : `${cls.name} is full, and so is ${fullDay.judgeName}'s ${day}.`,
      };
    } else if (trialRoom === 0) {
      state = {
        ...base,
        reason: 'trial-full',
        spotsOpen: 0,
        explanation: `${cls.trialName || 'Its trial'} is full, so ${cls.name} cannot take another dog.`,
      };
    } else if (classRoom === 0) {
      state = {
        ...base,
        reason: 'class-full',
        spotsOpen: 0,
        explanation: `${cls.name} is full.`,
      };
    } else {
      state = {
        ...base,
        reason: 'open',
        spotsOpen: Math.min(classRoom, trialRoom, judgeRoom),
        explanation: null,
      };
    }
    states.push(state);
  }
  const rows = states.filter(state => state.reason === 'open');
  const unknown = input.judgeDays === null || states.some(s => s.reason === 'limits-unknown');
  return { count: rows.length, rows, classes: states, unknown };
}
