import { describe, it, expect, vi, afterEach } from 'vitest';
import { achievementMappers } from './achievementMappers';

const FUTURE = 'Date earned cannot be in the future';

function errorsFor(date_earned: string) {
  return achievementMappers.validate({
    dog_id: 'dog-1',
    title: 'Novice Jumper',
    achievement_type: 'Title',
    organization: 'Other',
    date_earned,
  });
}

// The date is a calendar day, not an instant: parsing it as UTC midnight let
// tomorrow through west of Greenwich in the evening, and refused today east of it.
describe('achievementMappers.validate date', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('refuses tomorrow in the evening west of UTC', () => {
    vi.stubEnv('TZ', 'America/Chicago');
    vi.useFakeTimers({ now: new Date('2026-03-15T02:00:00Z') }); // 14 March, 9 pm
    expect(errorsFor('2026-03-15')).toContain(FUTURE);
    expect(errorsFor('2026-03-14')).not.toContain(FUTURE);
  });

  it('accepts today in the morning east of UTC', () => {
    vi.stubEnv('TZ', 'Asia/Tokyo');
    vi.useFakeTimers({ now: new Date('2026-03-13T23:00:00Z') }); // 14 March, 8 am
    expect(errorsFor('2026-03-14')).not.toContain(FUTURE);
    expect(errorsFor('2026-03-15')).toContain(FUTURE);
  });
});
