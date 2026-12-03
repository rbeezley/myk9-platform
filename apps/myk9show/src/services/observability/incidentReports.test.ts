import { describe, expect, it, vi } from 'vitest';
import {
  attemptReport,
  newIncidentReport,
  REPORT_RETRY_DELAYS_MS,
  reportIsDue,
} from './incidentReports';
import type { ShowDayProblemOutcome } from './showDayProblem';

const MIN = 60_000;

function sender(...outcomes: ShowDayProblemOutcome[]) {
  const send = vi.fn<() => Promise<ShowDayProblemOutcome>>();
  for (const outcome of outcomes) send.mockResolvedValueOnce(outcome);
  return send;
}

describe('attemptReport (MYK9-2402)', () => {
  it('acknowledges on reported and on already_open, then never sends again', async () => {
    for (const outcome of ['reported', 'already_open'] as const) {
      const report = newIncidentReport();
      const send = sender(outcome);

      await attemptReport(report, send, () => 0);
      await attemptReport(report, send, () => 100 * MIN);

      expect(send).toHaveBeenCalledTimes(1);
      expect(report.acknowledged).toBe(true);
    }
  });

  it('an error does not suppress the incident: it retries after 5 minutes and then reports', async () => {
    const report = newIncidentReport();
    const send = sender('error', 'reported');

    await attemptReport(report, send, () => 0);
    expect(report.acknowledged).toBe(false);

    await attemptReport(report, send, () => 4 * MIN);
    expect(send).toHaveBeenCalledTimes(1);

    await attemptReport(report, send, () => 5 * MIN);
    expect(send).toHaveBeenCalledTimes(2);
    expect(report.acknowledged).toBe(true);
  });

  it('rate_limited retries 5, then 15, then 30 minutes after each failure, then gives up', async () => {
    const report = newIncidentReport();
    const send = sender('rate_limited', 'rate_limited', 'rate_limited', 'rate_limited', 'reported');
    let now = 0;

    for (const delay of REPORT_RETRY_DELAYS_MS) {
      await attemptReport(report, send, () => now);
      expect(reportIsDue(report, now + delay - 1)).toBe(false);
      expect(reportIsDue(report, now + delay)).toBe(true);
      now += delay;
    }
    await attemptReport(report, send, () => now);

    expect(send).toHaveBeenCalledTimes(4);
    expect(reportIsDue(report, now + 1000 * MIN)).toBe(false);
  });

  it('rate_limited then success after the window reports', async () => {
    const report = newIncidentReport();
    const send = sender('rate_limited', 'reported');

    await attemptReport(report, send, () => 0);
    await attemptReport(report, send, () => 5 * MIN);

    expect(report.acknowledged).toBe(true);
  });

  it('signed_out sends nothing owed a delay: it is tried again at once next time', async () => {
    const report = newIncidentReport();
    const send = sender('signed_out', 'reported');

    await attemptReport(report, send, () => 0);
    await attemptReport(report, send, () => 1);

    expect(send).toHaveBeenCalledTimes(2);
    expect(report.acknowledged).toBe(true);
  });

  it('does not send a second time while one is in flight', async () => {
    const report = newIncidentReport();
    let finish: (outcome: ShowDayProblemOutcome) => void = () => {};
    const send = vi.fn(() => new Promise<ShowDayProblemOutcome>(resolve => (finish = resolve)));

    const first = attemptReport(report, send, () => 0);
    await attemptReport(report, send, () => 0);
    finish('reported');
    await first;

    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a send that throws counts as an error', async () => {
    const report = newIncidentReport();

    await attemptReport(
      report,
      () => Promise.reject(new Error('boom')),
      () => 0
    );

    expect(report.failures).toBe(1);
    expect(report.acknowledged).toBe(false);
  });
});
