import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getEntrySubmissionDenialMessage } from '@/components/shows/RegistrationWorkflow/entrySubmissionOutcomes';
import type { ShowEntryInput } from '@/store/entry-store-types';
import { joinPaperWaitlists } from './joinPaperWaitlist';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

const line = (classId = 'class-1') =>
  ({
    classId,
    dogId: 'dog-1',
    registrationData: { handlerId: 'person-1', handler: 'Dana Whitcomb' },
    joinWaitlist: true,
  }) as ShowEntryInput;

describe('joinPaperWaitlists: classes staff put on the waitlist (MYK9-3666)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: { id: 'wait-1', position: 3 }, error: null });
  });

  it('queues the dog as a mail-in row, needing no owner account, and reports its place', async () => {
    const [settled] = await joinPaperWaitlists([line()]);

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
      feeCents: 0,
    });
  });

  it("says so when the dog already holds a spot from someone's own online request", async () => {
    rpc.mockResolvedValue({
      data: { id: 'wait-9', position: 1, exhibitor_id: 'profile-2', joined_via: 'online' },
      error: null,
    });

    const [outcome] = await joinPaperWaitlists([line()]);

    expect(outcome).toMatchObject({ outcome: 'denied', waitlistEntryId: null });
    expect(getEntrySubmissionDenialMessage(outcome!)).toBe(
      'is already on the waitlist from an online request, so no spot was added.'
    );
  });

  it('counts a spot the desk already added, linked to an account or not, as joined', async () => {
    rpc.mockResolvedValue({
      data: { id: 'wait-9', position: 1, exhibitor_id: 'profile-2', joined_via: 'mail_in' },
      error: null,
    });

    expect(await joinPaperWaitlists([line()])).toMatchObject([
      { outcome: 'waitlisted', waitlistEntryId: 'wait-9' },
    ]);
  });

  it.each([
    [
      'The waitlist is full. Raise the waitlist size in Waitlist settings to add this dog: X',
      'could not join the waitlist because the waitlist is full.',
    ],
    [
      'The waitlist has closed (it ends no later than entries do). Add this dog as a late entry instead: X',
      'could not join the waitlist because the waitlist has closed.',
    ],
    [
      'Only show secretaries may create mail-in waitlist rows',
      'was not added to the waitlist. Only a show secretary can add it.',
    ],
    [
      'This class cannot be waitlisted, because the dog was moved out of it. Use Move back on the new entry instead: X',
      'was moved out of this class, so it cannot be entered in it again. Only Move back returns it.',
    ],
    [
      'This class cannot be waitlisted, because the dog is already entered in it: X',
      'is already entered in this class, so it was not added to the waitlist.',
    ],
    ['class class-1 not found', 'was not added to the waitlist. Use Add entry to try again.'],
  ])('after "%s", says what happened and still queues the next class', async (message, said) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    rpc.mockResolvedValueOnce({ data: null, error: { message, code: 'P0001' } });

    const [refused, next] = await joinPaperWaitlists([line(), line('class-2')]);

    expect(refused).toMatchObject({ classId: 'class-1', outcome: 'denied', entryId: null });
    expect(getEntrySubmissionDenialMessage(refused!)).toBe(said);
    expect(next).toMatchObject({ classId: 'class-2', outcome: 'waitlisted' });
    expect(rpc).toHaveBeenCalledTimes(2);
    logged.mockRestore();
  });

  const lost = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } };

  it('asks once more when the reply is lost, so a saved spot is reported as theirs', async () => {
    rpc.mockResolvedValueOnce(lost);

    const [outcome] = await joinPaperWaitlists([line()]);

    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
    expect(outcome).toMatchObject({ outcome: 'waitlisted', waitlistEntryId: 'wait-1' });
  });

  it('with no answer twice, says the spot is unconfirmed rather than not added', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    rpc.mockResolvedValue(lost);

    const [outcome] = await joinPaperWaitlists([line()]);

    expect(rpc).toHaveBeenCalledTimes(2);
    expect(getEntrySubmissionDenialMessage(outcome!)).toBe(
      'may or may not be on the waitlist, because no answer came back. Check the Waitlist tab.'
    );
    logged.mockRestore();
  });

  it.each(['Only show secretaries may create mail-in waitlist rows', 'JWT expired'])(
    'after a lost reply, "%s" does not say the first ask saved nothing',
    async message => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      rpc
        .mockResolvedValueOnce(lost)
        .mockResolvedValueOnce({ data: null, error: { message, code: 'PGRST301' } });

      const [outcome] = await joinPaperWaitlists([line()]);

      expect(outcome).toMatchObject({ denialReason: 'desk waitlist join unconfirmed' });
      logged.mockRestore();
    }
  );

  it('says an empty answer is unconfirmed, not refused', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: null });

    const [outcome] = await joinPaperWaitlists([line()]);

    expect(outcome).toMatchObject({ denialReason: 'desk waitlist join unconfirmed' });
    logged.mockRestore();
  });

  it('after a lost reply, a refusal of the second ask is the answer', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    rpc.mockResolvedValueOnce(lost).mockResolvedValueOnce({
      data: null,
      error: { message: 'The waitlist is full. X', code: '42501' },
    });

    const [outcome] = await joinPaperWaitlists([line()]);

    expect(getEntrySubmissionDenialMessage(outcome!)).toBe(
      'could not join the waitlist because the waitlist is full.'
    );
    logged.mockRestore();
  });
});
