import { describe, expect, it } from 'vitest';
import {
  getEmailDeliveryStatusPresentation,
  getEmailRecoveryHref,
  normalizeEmailDeliveryRow,
} from './readModel';

describe('email delivery history read model', () => {
  it.each([
    ['delivered', 'Delivered'],
    ['sent', 'Sent — awaiting delivery confirmation'],
    ['bounced', 'Needs attention'],
    ['failed', 'Needs attention'],
    ['complained', 'Needs attention'],
    ['unknown-provider-status', 'Status unavailable'],
  ])('maps %s to truthful status copy', (status, label) => {
    expect(getEmailDeliveryStatusPresentation(status).label).toBe(label);
  });

  it('never treats an unknown provider status as delivered', () => {
    expect(getEmailDeliveryStatusPresentation('future_status')).toMatchObject({
      kind: 'unavailable',
      label: 'Status unavailable',
    });
  });

  it('uses provider update time when available and safe fallback copy for missing recipient', () => {
    const row = normalizeEmailDeliveryRow({
      id: 'attempt-1',
      show_id: 'show-1',
      source_kind: 'heritage_confirmation',
      lifecycle_step_type: null,
      related_id: 'reg-9',
      recipient_name: null,
      recipient_email: null,
      attempted_at: '2026-08-17T10:00:00Z',
      status_updated_at: '2026-08-17T10:02:00Z',
      delivery_status: 'delivered',
      failure_summary: null,
    });

    expect(row.relatedId).toBe('reg-9');
    expect(row.recipient).toBe('Details unavailable');
    expect(row.relevantAt).toBe('2026-08-17T10:02:00Z');
  });

  // MYK9-3501: an automatic email is named for what happened, never "Lifecycle — ...".
  it.each([
    ['accepted', 'Entry accepted'],
    ['waitlisted', 'Entry waitlisted'],
    ['day_before_reminder', 'Day-before reminder'],
    ['some_future_step', 'Email'],
  ])('labels the %s automatic email plainly', (step, label) => {
    const row = normalizeEmailDeliveryRow({
      id: 'attempt-3',
      show_id: 'show-1',
      source_kind: 'lifecycle',
      lifecycle_step_type: step,
      related_id: null,
      recipient_name: null,
      recipient_email: null,
      attempted_at: '2026-08-17T10:00:00Z',
      status_updated_at: null,
      delivery_status: 'sent',
      failure_summary: null,
    });

    expect(row.typeLabel).toBe(label);
  });

  it('labels show message emails plainly', () => {
    const row = normalizeEmailDeliveryRow({
      id: 'attempt-2',
      show_id: 'show-1',
      source_kind: 'show_message',
      lifecycle_step_type: null,
      related_id: 'msg-1',
      recipient_name: null,
      recipient_email: 'a@example.com',
      attempted_at: '2026-11-04T12:00:00Z',
      status_updated_at: null,
      delivery_status: 'sent',
      failure_summary: null,
    });
    expect(row.typeLabel).toBe('Show message');
  });

  it('labels the registry deadline reminder and links to the Finish list (MYK9-2077)', () => {
    const row = normalizeEmailDeliveryRow({
      id: 'attempt-3',
      show_id: 'show-1',
      source_kind: 'registry_deadline_reminder',
      lifecycle_step_type: null,
      related_id: 'show-1',
      recipient_name: null,
      recipient_email: 'secretary@example.com',
      attempted_at: '2026-11-22T12:00:00Z',
      status_updated_at: null,
      delivery_status: 'bounced',
      failure_summary: 'The recipient mail server rejected this email.',
    });
    expect(row.typeLabel).toBe('Results deadline reminder');
    expect(row.recoveryHref).toBe('/shows/show-1/results#finish-the-show');
  });

  it('labels the judge record send (MYK9-1977)', () => {
    const row = normalizeEmailDeliveryRow({
      id: 'attempt-judge',
      show_id: 'show-1',
      source_kind: 'judge_record',
      lifecycle_step_type: null,
      related_id: 'derived-id',
      recipient_name: null,
      recipient_email: 'judge@example.com',
      attempted_at: '2026-11-28T12:00:00Z',
      status_updated_at: null,
      delivery_status: 'sent',
      failure_summary: null,
    });
    expect(row.typeLabel).toBe("Judge's record");
    expect(row.recipient).toBe('judge@example.com');
  });

  it.each([
    ['registration_confirmation', 'Receipt'],
    ['heritage_confirmation', 'Full confirmation'],
    ['show_reminder', 'Reminder'],
  ])('labels the exhibitor %s email as her own email names it (MYK9-1999)', (kind, label) => {
    const row = normalizeEmailDeliveryRow({
      id: `attempt-${kind}`,
      show_id: 'show-1',
      source_kind: kind,
      lifecycle_step_type: null,
      related_id: 'entry-1',
      recipient_name: 'Ada Lovelace',
      recipient_email: 'ada@example.com',
      attempted_at: '2026-11-20T15:00:00Z',
      status_updated_at: null,
      delivery_status: 'sent',
      failure_summary: null,
    });
    expect(row.typeLabel).toBe(label);
  });

  it('labels the automatic show-changed email by what happened to the show', () => {
    const row = normalizeEmailDeliveryRow({
      id: 'attempt-3',
      show_id: 'show-1',
      source_kind: 'lifecycle',
      lifecycle_step_type: 'show_changed',
      related_id: 'job-1',
      recipient_name: 'Ada Lovelace',
      recipient_email: 'ada@example.com',
      attempted_at: '2026-11-17T12:00:00Z',
      status_updated_at: null,
      delivery_status: 'sent',
      failure_summary: null,
    });
    expect(row.typeLabel).toBe('Date or venue changed');
  });

  it('labels the automatic judge-changed email in plain words', () => {
    const row = normalizeEmailDeliveryRow({
      id: 'attempt-4',
      show_id: 'show-1',
      source_kind: 'lifecycle',
      lifecycle_step_type: 'judge_changed',
      related_id: 'job-2',
      recipient_name: 'Ada Lovelace',
      recipient_email: 'ada@example.com',
      attempted_at: '2026-11-17T12:00:00Z',
      status_updated_at: null,
      delivery_status: 'sent',
      failure_summary: null,
    });
    expect(row.typeLabel).toBe('Judge changed');
  });

  it('labels the automatic entry-changed email in plain words', () => {
    const row = normalizeEmailDeliveryRow({
      id: 'attempt-5',
      show_id: 'show-1',
      source_kind: 'lifecycle',
      lifecycle_step_type: 'entry_changed',
      related_id: 'job-3',
      recipient_name: 'Ada Lovelace',
      recipient_email: 'ada@example.com',
      attempted_at: '2026-11-17T12:00:00Z',
      status_updated_at: null,
      delivery_status: 'sent',
      failure_summary: null,
    });
    expect(row.typeLabel).toBe('Entry changed');
  });

  it.each([
    ['pulled_out', 'Pulled out'],
    ['refund_denied', 'Refund denied'],
    ['show_cancelled', 'Show cancelled'],
  ])(
    'labels the automatic %s email in Delivery history as "%s" (MYK9-2001, MYK9-2127)',
    (step, label) => {
      const row = normalizeEmailDeliveryRow({
        id: 'attempt-6',
        show_id: 'show-1',
        source_kind: 'lifecycle',
        lifecycle_step_type: step,
        related_id: 'job-4',
        recipient_name: 'Ada Lovelace',
        recipient_email: 'ada@example.com',
        attempted_at: '2026-11-17T12:00:00Z',
        status_updated_at: null,
        delivery_status: 'sent',
        failure_summary: null,
      });
      expect(row.typeLabel).toBe(label);
    }
  );

  it('routes failures to the existing owner surface', () => {
    expect(getEmailRecoveryHref('registration_confirmation', 'show-1')).toBe(
      '/shows/show-1/entries'
    );
    expect(getEmailRecoveryHref('lifecycle', 'show-1')).toBe(
      '/secretary/messages?showId=show-1&view=email#scheduled-emails'
    );
    expect(getEmailRecoveryHref('waitlist_notification', 'show-1')).toBe(
      '/shows/show-1/entries?tab=waitlist'
    );
    expect(getEmailRecoveryHref('registry_results_submission', 'show-1')).toBe(
      '/shows/show-1/results?step=submit'
    );
  });
});
