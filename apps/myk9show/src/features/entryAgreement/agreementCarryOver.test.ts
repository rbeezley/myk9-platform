import { afterEach, describe, expect, it } from 'vitest';
import {
  AGREEMENT_CARRY_MS,
  carriedAgreement,
  forgetRecordedAgreement,
  rememberRecordedAgreement,
} from './agreementCarryOver';

const at = 1_000_000;
const recorded = {
  acceptanceId: 'tick-1',
  agreementText: 'Wording.',
  acceptedAt: '2027-01-02T02:55:20.000Z',
  userId: 'user-1',
  showId: 'show-1',
  dogIds: ['dog-1', 'dog-2'],
  recordedAtMs: at,
};

afterEach(forgetRecordedAgreement);

describe('carriedAgreement (MYK9-3920)', () => {
  it('stands for the same person, show, wording and covered dogs', () => {
    rememberRecordedAgreement(recorded);
    expect(carriedAgreement('user-1', 'show-1', 'Wording.', ['dog-2'], at + 1000)).toEqual({
      acceptanceId: 'tick-1',
      agreementText: 'Wording.',
      acceptedAt: '2027-01-02T02:55:20.000Z',
    });
  });

  it.each([
    ['another person', 'user-2', 'show-1', 'Wording.', ['dog-1'], at],
    ['another show', 'user-1', 'show-2', 'Wording.', ['dog-1'], at],
    ['changed wording', 'user-1', 'show-1', 'New wording.', ['dog-1'], at],
    ['a dog not covered', 'user-1', 'show-1', 'Wording.', ['dog-1', 'dog-3'], at],
    ['no dogs', 'user-1', 'show-1', 'Wording.', [], at],
    ['signed out', undefined, 'show-1', 'Wording.', ['dog-1'], at],
    ['too old', 'user-1', 'show-1', 'Wording.', ['dog-1'], at + AGREEMENT_CARRY_MS + 1],
    ['a clock before the record', 'user-1', 'show-1', 'Wording.', ['dog-1'], at - 1],
  ])('asks again for %s', (_why, userId, showId, wording, dogIds, now) => {
    rememberRecordedAgreement(recorded);
    expect(carriedAgreement(userId, showId, wording, dogIds, now)).toBeUndefined();
  });

  it('holds nothing until one is recorded', () => {
    expect(carriedAgreement('user-1', 'show-1', 'Wording.', ['dog-1'], at)).toBeUndefined();
  });
});
