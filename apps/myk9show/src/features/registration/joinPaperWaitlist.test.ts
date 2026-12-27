import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import type { ShowEntryInput } from '@/store/entry-store-types';
import { joinPaperWaitlists } from './joinPaperWaitlist';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

const outcome = (over: Partial<EntrySubmissionOutcome> = {}): EntrySubmissionOutcome => ({
  dogId: 'dog-1',
  classId: 'class-1',
  outcome: 'denied',
  entryId: null,
  waitlistEntryId: null,
  waitlistPosition: null,
  feeCents: 0,
  capacityOverride: false,
  denialReason: null,
  ...over,
});
const line = (over: Partial<ShowEntryInput> = {}) =>
  ({
    classId: 'class-1',
    dogId: 'dog-1',
    registrationData: { handlerId: 'person-1', handler: 'Dana Whitcomb' },
    joinWaitlist: true,
    ...over,
  }) as ShowEntryInput;

describe('joinPaperWaitlists: an owner with no account (MYK9-3666)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: { id: 'wait-1', position: 3 }, error: null });
  });

  it('queues the refused dog as a mail-in row and reports its place', async () => {
    const [settled] = await joinPaperWaitlists([outcome()], [line()]);

    expect(rpc).toHaveBeenCalledWith('add_to_waitlist', {
      p_class_id: 'class-1',
      p_exhibitor_id: null,
      p_dog_id: 'dog-1',
      p_joined_via: 'mail_in',
      p_handler_id: 'person-1',
      p_handler_name: 'Dana Whitcomb',
    });
    expect(settled).toMatchObject({
      outcome: 'waitlisted',
      waitlistEntryId: 'wait-1',
      waitlistPosition: 3,
    });
  });

  it.each([
    ['a dog the server already queued', outcome({ outcome: 'waitlisted' }), line()],
    ['a dog that was entered', outcome({ outcome: 'created' }), line()],
    ['a refusal with its own reason', outcome({ denialReason: 'wait list is full' }), line()],
    ['a class she did not put on the waitlist', outcome(), line({ joinWaitlist: undefined })],
  ])('leaves %s alone', async (_label, given, entry) => {
    expect(await joinPaperWaitlists([given], [entry])).toEqual([given]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('keeps the class reported as not entered when the waitlist refuses it', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { message: 'The waitlist is full.' } });

    expect(await joinPaperWaitlists([outcome()], [line()])).toEqual([outcome()]);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
