import { describe, expect, it } from 'vitest';
import {
  DESK_PAYMENT_NOT_ALLOWED_CODE,
  ENTRIES_CLOSED_MESSAGE,
  ENTRY_SUBMIT_FAILED,
  PlainEntryError,
  entrySubmitErrorMessage,
} from './entrySubmitErrorCopy';
import { OWNER_ADDRESS_REQUIRED_CODE } from './ownerAddress';
import { WAIVER_REQUIRED_CODE } from '@/features/waivers/waiverCodes';
import { createDatabaseError } from '@/services/database/databaseError';

describe('entrySubmitErrorMessage (MYK9-1823)', () => {
  it.each([
    ['a developer string', new Error('Invariant: submitShowRegistration called with credit_card')],
    ['a database error', createDatabaseError({ message: 'permission denied', code: '42501' })],
    ['a network failure', new TypeError('Failed to fetch')],
    ['a thrown string', 'boom'],
    ['nothing at all', undefined],
  ])('falls back to the fixed sentence for %s', (_label, error) => {
    expect(entrySubmitErrorMessage(error, 'exhibitorSubmit')).toBe(
      ENTRY_SUBMIT_FAILED.exhibitorSubmit
    );
  });

  it('picks the sentence for the path that failed', () => {
    const error = new Error('Failed to add entry');
    expect(entrySubmitErrorMessage(error, 'cardCheckout')).toBe(ENTRY_SUBMIT_FAILED.cardCheckout);
    expect(entrySubmitErrorMessage(error, 'organizerSubmit')).toBe(
      ENTRY_SUBMIT_FAILED.organizerSubmit
    );
  });

  it('shows a sentence the flow worded on purpose as it is', () => {
    const message =
      'Entries are closed for this show. Contact the show secretary for late-entry help.';
    expect(entrySubmitErrorMessage(new PlainEntryError(message), 'exhibitorSubmit')).toBe(message);
  });

  // MYK9-3415: entries can close while the exhibitor is still on Payment.
  it.each(['exhibitorSubmit', 'waitlistJoin', 'drawRequest'] as const)(
    'says entries are closed when the server refuses a late %s',
    path => {
      const error = createDatabaseError({
        message: 'entry period has closed for show 3f0c1d9e-0000-0000-0000-000000000001',
        code: '42501',
      });
      expect(entrySubmitErrorMessage(error, path)).toBe(ENTRIES_CLOSED_MESSAGE);
    }
  );

  it('shows the owner-address refusal the server wrote for the exhibitor', () => {
    const message =
      "Add the owner's city to enter Rover in an AKC trial. AKC prints the owner's address in the marked catalog.";
    const error = createDatabaseError({ message, code: OWNER_ADDRESS_REQUIRED_CODE });
    expect(entrySubmitErrorMessage(error, 'exhibitorSubmit')).toBe(message);
  });

  it('shows the desk-payment refusal the server wrote (MYK9-2520)', () => {
    const message = "You can't record a payment for this club's show.";
    const error = createDatabaseError({ message, code: DESK_PAYMENT_NOT_ALLOWED_CODE });
    expect(entrySubmitErrorMessage(error, 'organizerSubmit')).toBe(message);
  });

  it.each([
    'This class was cancelled, so it can no longer be entered: Novice Container',
    'This class is full and is not taking a waitlist: Novice Container',
    // MYK9-2685: add_to_waitlist's denials.
    'This class cannot be entered online again after the dog was withdrawn or pulled from it. Contact the show secretary: Novice Container',
    'This class already has this dog on its waitlist under another exhibitor. Contact the show secretary: Novice Container',
  ])('shows the class refusal the server wrote: %s', closed => {
    expect(
      entrySubmitErrorMessage(
        createDatabaseError({ message: closed, code: '42501' }),
        'exhibitorSubmit'
      )
    ).toBe(closed);
  });

  it('shows no other 42501 text', () => {
    expect(
      entrySubmitErrorMessage(
        createDatabaseError({ message: 'caller does not own dog 123', code: '42501' }),
        'exhibitorSubmit'
      )
    ).toBe(ENTRY_SUBMIT_FAILED.exhibitorSubmit);
  });

  it('writes no em dashes and no software words into the fixed sentences', () => {
    for (const sentence of Object.values(ENTRY_SUBMIT_FAILED)) {
      expect(sentence).not.toMatch(/—|server|\brequest\b|invalid|session|registration/i);
    }
  });
});

describe('the club waiver refusal (MYK9-3064)', () => {
  it('shows the entries check sentence, which names the waivers to accept', () => {
    const message = "Accept the club's waivers for this show before entering: Grounds rules";
    expect(
      entrySubmitErrorMessage(
        createDatabaseError({ message, code: WAIVER_REQUIRED_CODE }),
        'exhibitorSubmit'
      )
    ).toBe(message);
  });
});
