import { describe, expect, it, vi } from 'vitest';
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import { handOffStaffCard } from './staffCardHandoff';

const created = (entryId: string | null, feeCents: number): EntrySubmissionOutcome => ({
  dogId: 'dog-1',
  classId: `class-${entryId ?? 'w'}`,
  outcome: entryId ? 'created' : 'waitlisted',
  entryId,
  waitlistEntryId: entryId ? null : 'wl-1',
  feeCents,
  capacityOverride: false,
});

function run(
  outcomes: EntrySubmissionOutcome[],
  readFormDueCents: () => Promise<number>,
  link: { ok: true; url: string } | { ok: false; message: string } = {
    ok: true,
    url: 'https://checkout.stripe.com/c/pay/cs_1',
  }
) {
  const requestLink = vi
    .fn()
    .mockResolvedValue(
      link.ok ? { ...link, subtotalCents: 0, platformFeeCents: 0, totalCents: 0 } : link
    );
  const goTo = vi.fn();
  const result = handOffStaffCard({
    showId: 'show-1',
    formId: 'form-1',
    created: outcomes,
    origin: 'https://myk9show.com',
    readFormDueCents,
    requestLink,
    goTo,
  });
  return { result, requestLink, goTo };
}

describe('handOffStaffCard (MYK9-2931)', () => {
  it("goes straight to Stripe's card page for the created entries when the form owes them in full", async () => {
    const { result, requestLink, goTo } = run(
      [created('e-1', 3000), created(null, 0), created('e-2', 2500)],
      async () => 5500
    );

    await expect(result).resolves.toEqual({ kind: 'redirecting' });
    expect(requestLink).toHaveBeenCalledWith({
      entryIds: ['e-1', 'e-2'],
      successUrl: 'https://myk9show.com/shows/show-1/entries',
      cancelUrl: 'https://myk9show.com/shows/show-1/entries',
    });
    expect(goTo).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_1');
  });

  it('charges only these entries when the form also owes older ones', async () => {
    const { result, requestLink } = run([created('e-1', 3000)], async () => 8000);
    await expect(result).resolves.toEqual({ kind: 'redirecting' });
    expect(requestLink).toHaveBeenCalledWith(expect.objectContaining({ entryIds: ['e-1'] }));
  });

  // Codex PR 5115 round 2: money the form already held covered part of the entry; the card page
  // charges full fees, so it would take more than is owed.
  it('does not open the card page when money on the form covered part of the entry', async () => {
    const { result, requestLink, goTo } = run([created('e-1', 3000)], async () => 1200);
    await expect(result).resolves.toEqual({
      kind: 'notOpened',
      outcome: { formId: 'form-1', owedCents: 1200, cardNotOpened: true },
    });
    expect(requestLink).not.toHaveBeenCalled();
    expect(goTo).not.toHaveBeenCalled();
  });

  it('does not open the card page when the form is covered in full', async () => {
    const { result } = run([created('e-1', 3000)], async () => -500);
    await expect(result).resolves.toEqual({
      kind: 'notOpened',
      outcome: { formId: 'form-1', owedCents: 0, cardNotOpened: true },
    });
  });

  it('never opens the card page on a balance it could not read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result, requestLink } = run([created('e-1', 3000)], async () => {
      throw new Error('offline');
    });
    await expect(result).resolves.toEqual({
      kind: 'notOpened',
      outcome: { formId: 'form-1', owedCents: null, cardNotOpened: true },
    });
    expect(requestLink).not.toHaveBeenCalled();
  });

  it('has nothing to charge when every class was waitlisted', async () => {
    const readDue = vi.fn();
    const { result, requestLink } = run([created(null, 0)], readDue);
    await expect(result).resolves.toEqual({ kind: 'nothingDue' });
    expect(readDue).not.toHaveBeenCalled();
    expect(requestLink).not.toHaveBeenCalled();
  });

  it('stays, with the reason, when no link was made', async () => {
    const { result, goTo } = run([created('e-1', 3000)], async () => 3000, {
      ok: false,
      message: 'No link was made.',
    });
    await expect(result).resolves.toEqual({ kind: 'failed', message: 'No link was made.' });
    expect(goTo).not.toHaveBeenCalled();
  });
});
