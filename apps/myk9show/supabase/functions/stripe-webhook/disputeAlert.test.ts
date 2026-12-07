// @vitest-environment node
// MYK9-1960: a chargeback alert is urgent, so the database pages every site admin's
// phone once (MYK9-2402's channel). The lock screen gets the kind and show only.
import { describe, expect, it, vi } from 'vitest';
import { buildAlertRow, type AlertRow } from '../_shared/alertAdminCore';
import { alertDisputeCreated, type DisputeAlert, type DisputeLike } from './disputeAlert';

const dispute: DisputeLike = {
  id: 'dp_1',
  amount: 4500,
  reason: 'fraudulent',
  payment_intent: 'pi_1',
};

describe('alertDisputeCreated', () => {
  it('raises one urgent dispute alert carrying the order’s show', async () => {
    const alertAdmin = vi.fn<DisputeAlert>(async () => undefined);
    const findShowId = vi.fn(async () => 'show-1');

    await alertDisputeCreated({ alertAdmin, findShowId }, dispute);

    expect(findShowId).toHaveBeenCalledWith('pi_1');
    expect(alertAdmin).toHaveBeenCalledWith(
      'Chargeback opened against an entry payment',
      expect.stringContaining('dp_1'),
      {
        source: 'stripe-webhook',
        dedupeKey: 'dispute-created-dp_1',
        urgent: true,
        pageKind: 'dispute',
        pageShowId: 'show-1',
      }
    );
  });

  it('still pages, without a show, when the order cannot be read', async () => {
    const alertAdmin = vi.fn<DisputeAlert>(async () => undefined);
    const findShowId = vi.fn(async () => {
      throw new Error('timeout');
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await alertDisputeCreated(
      { alertAdmin, findShowId },
      { ...dispute, payment_intent: { id: 'pi_2' } }
    );

    expect(findShowId).toHaveBeenCalledWith('pi_2');
    expect(alertAdmin.mock.calls[0]?.[2]).toMatchObject({ urgent: true, pageShowId: null });
  });

  it('skips the lookup when the dispute names no payment intent', async () => {
    const alertAdmin = vi.fn<DisputeAlert>(async () => undefined);
    const findShowId = vi.fn(async () => 'show-1');

    await alertDisputeCreated({ alertAdmin, findShowId }, { ...dispute, payment_intent: null });

    expect(findShowId).not.toHaveBeenCalled();
    expect(alertAdmin.mock.calls[0]?.[2]).toMatchObject({ pageKind: 'dispute', pageShowId: null });
  });

  it('a re-delivered event stores no second row, so the phone is paged once', async () => {
    // The partial unique index on open (source, dedupe_key): a second insert is refused,
    // and only a stored urgent row reaches the AFTER INSERT page trigger.
    const stored: AlertRow[] = [];
    const alertAdmin: DisputeAlert = async (subject, html, opts) => {
      const row = buildAlertRow(subject, html, opts);
      if (!stored.some(r => r.source === row.source && r.dedupe_key === row.dedupe_key)) {
        stored.push(row);
      }
    };
    const deps = { alertAdmin, findShowId: async () => 'show-1' };

    await alertDisputeCreated(deps, dispute);
    await alertDisputeCreated(deps, dispute);

    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      urgent: true,
      page_kind: 'dispute',
      page_show_id: 'show-1',
      page_state: 'pending',
    });
    // Nothing from the email body reaches the page columns.
    expect(JSON.stringify([stored[0].page_kind, stored[0].page_show_id])).not.toContain('4500');
  });
});
