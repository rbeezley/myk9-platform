import { DATABASE_ACCESS_RUNBOOK } from './remediationTarget';
/**
 * MYK9-394 regression guard.
 *
 * The defect: `getHealthCheckRemediation` chose an owner and a recovery link by
 * regex-matching the diagnostic text, so the live `applied_acl_grants` failure
 * whose detail happened to name `service_role` was routed to the RBAC role
 * editor, while the `authenticated`-only wording of the SAME check matched
 * nothing and rendered as unowned. These tests assert the returned values, and
 * above all that three different wordings of one key are indistinguishable.
 */
import { describe, expect, it } from 'vitest';
import { getHealthCheckRemediation } from './systemHealthSelectors';
import { HEALTH_CHECK_REMEDIATION } from './healthCheckRemediationMap';
import { HEALTH_COVERAGE_SURFACES } from './healthCoverage';
import { fullRouteRegistry } from '@/routes/routeRegistry';
import type { HealthCheck } from './systemHealthTypes';
import { buildSnapshot } from '../../../supabase/functions/_shared/systemHealthChecks';

const RUNBOOK_URL =
  'https://github.com/rbeezley/myk9-platform/blob/main/docs/operations/health-check-runbooks.md';

function check(overrides: Partial<HealthCheck> & { key: string }): HealthCheck {
  return {
    label: 'Some check',
    status: 'fail',
    detail: '',
    checkedAt: null,
    verification: 'proven',
    ...overrides,
  };
}

/** The routes the app actually mounts — the link targets are checked against this. */
const LIVE_ROUTES = new Set(Object.keys(fullRouteRegistry));

const ACL_KEYS = ['applied_acl_grants', 'anon_grants', 'public_schema_create_acl'] as const;

describe('keyed health-check remediation', () => {
  it('routes every public-schema ACL check to the database access contract owner', () => {
    for (const key of ACL_KEYS) {
      const remediation = getHealthCheckRemediation(check({ key }));

      expect(remediation.ownerLabel).toBe('Database Access Contract');
      expect(remediation.target).toEqual({ kind: 'external', href: DATABASE_ACCESS_RUNBOOK });
      // Triage must not be sent to the role editor: it cannot repair SQL grants.
      expect(remediation.target.href).not.toBe('/admin/permissions');
      expect(remediation.ownerLabel).not.toBe('Permissions');
      // A concrete next proof step, not a shrug.
      expect(remediation.nextStep).toContain('grants migration');
      expect(remediation.nextStep).toContain('full run');
    }
  });

  // THE core guard. Reverting to text-regex routing must break this.
  it.each(ACL_KEYS)(
    'gives %s an identical owner and link regardless of how the diagnostic is worded',
    key => {
      const authenticatedOnly = getHealthCheckRemediation(
        check({
          key,
          label: 'Applied ACL grants',
          detail: 'entries: authenticated has SELECT, INSERT; expected SELECT',
        })
      );
      const serviceRole = getHealthCheckRemediation(
        check({
          key,
          label: 'Applied ACL grants',
          detail: 'entries: service_role privileges diverge from the declared role contract',
        })
      );
      const differentTable = getHealthCheckRemediation(
        check({
          key,
          label: 'Applied ACL grants',
          detail: 'show_eve_nudge_log: unexpected table in the applied grant set',
        })
      );

      expect(serviceRole.ownerLabel).toBe(authenticatedOnly.ownerLabel);
      expect(serviceRole.target.href).toBe(authenticatedOnly.target.href);
      expect(serviceRole.actionLabel).toBe(authenticatedOnly.actionLabel);
      expect(differentTable.ownerLabel).toBe(authenticatedOnly.ownerLabel);
      expect(differentTable.target.href).toBe(authenticatedOnly.target.href);
      expect(differentTable.actionLabel).toBe(authenticatedOnly.actionLabel);
      // And none of the three may drift to the RBAC surface.
      for (const r of [authenticatedOnly, serviceRole, differentTable]) {
        expect(r.target.href).not.toBe('/admin/permissions');
      }
    }
  );

  it('keeps a mapped key on its own owner even when the detail names another domain', () => {
    // `migrations` is text that matches /migration/ AND /payment/ here; the key wins.
    const remediation = getHealthCheckRemediation(
      check({
        key: 'migrations',
        label: 'Migrations',
        detail: 'stripe payment refund payout deleted restore role permission sync queue',
      })
    );

    expect(remediation.ownerLabel).toBe('Database Migrations');
    expect(remediation.target.href).toMatch(/health-check-runbooks\.md#migrations$/);
  });

  it('routes the runner-level failure keys to the health runner owner', () => {
    for (const key of ['probe', 'malformed-checks']) {
      expect(getHealthCheckRemediation(check({ key })).ownerLabel).toBe('Health Runner');
    }
  });

  it.each([
    'background_jobs',
    'migrations',
    'class_results_push',
    'platform_settings_singleton',
    'probe',
  ])('links %s to its own section of the health check runbooks', key => {
    const remediation = getHealthCheckRemediation(check({ key }));

    expect(remediation.target).toEqual({
      kind: 'external',
      href: `https://github.com/rbeezley/myk9-platform/blob/main/docs/operations/health-check-runbooks.md#${key}`,
    });
    expect(remediation.actionLabel).toBe('Open Health Check Runbook');
  });

  it('sends malformed-checks to the health runner section of the runbook', () => {
    expect(getHealthCheckRemediation(check({ key: 'malformed-checks' })).target).toEqual({
      kind: 'external',
      href: `${RUNBOOK_URL}#probe`,
    });
  });

  it('never sends an inferred operations check to admin help', () => {
    const remediation = getHealthCheckRemediation(
      check({ key: 'nightly_cron_x', label: 'Cron job', detail: 'scheduler stalled' })
    );

    expect(remediation.target).toEqual({ kind: 'external', href: `${RUNBOOK_URL}#probe` });
  });

  it('gives every key the runner emits a real route or an approved runbook, never admin help', () => {
    const now = Date.UTC(2026, 10, 29);
    const emitted = new Set<string>([
      ...buildSnapshot({}, { now }).checks.map(c => c.key),
      ...buildSnapshot(null, { now }).checks.map(c => c.key),
      'malformed-checks',
    ]);
    expect(emitted.size).toBeGreaterThanOrEqual(15);

    for (const key of emitted) {
      const { target } = getHealthCheckRemediation(check({ key }));
      expect(target.href, key).not.toBe('/admin/help');
      if (target.kind === 'route') {
        expect(LIVE_ROUTES.has(target.href), `${key} -> ${target.href}`).toBe(true);
      } else {
        expect(target.href, key).toMatch(
          /^https:\/\/github\.com\/rbeezley\/myk9-platform\/blob\/main\/docs\/operations\/(START-HERE\.md|health-check-runbooks\.md#(background_jobs|migrations|class_results_push|platform_settings_singleton|probe))$/
        );
      }
    }
  });

  it('falls back safely, and generically, for an unknown check key', () => {
    const remediation = getHealthCheckRemediation(
      check({ key: 'totally-new-check', label: 'Brand new', detail: 'no idea' })
    );

    expect(remediation.ownerLabel).toBe('Owner incomplete');
    expect(remediation.target).toEqual({ kind: 'external', href: `${RUNBOOK_URL}#probe` });
    expect(remediation.actionLabel).toBe('Open Health Check Runbook');
    expect(remediation.nextStep).toContain('has no owner yet');
    expect(remediation.coverageIncomplete).toBe(false);
  });

  it('labels an inferred owner as inferred rather than asserting it', () => {
    // An unmapped key may still be categorised, but never silently.
    const remediation = getHealthCheckRemediation(
      check({ key: 'replication_queue', label: 'Replication queue', detail: 'Queue is stale' })
    );

    expect(remediation.target.href).toBe('/admin/support');
    expect(remediation.nextStep).toContain('Unmapped check key');
  });

  it('covers every check key the coverage registry declares', () => {
    const declared = HEALTH_COVERAGE_SURFACES.map(s => s.checkKey).filter(
      (k): k is string => typeof k === 'string'
    );
    expect(declared.length).toBeGreaterThan(0);
    for (const key of declared) {
      expect(HEALTH_CHECK_REMEDIATION).toHaveProperty(key);
    }
  });

  it('points every mapped route at a route that exists in the app', () => {
    for (const [key, route] of Object.entries(HEALTH_CHECK_REMEDIATION)) {
      if (route.target.kind === 'route')
        expect(LIVE_ROUTES.has(route.target.href), `${key} -> ${route.target.href}`).toBe(true);
      expect(route.ownerLabel.length).toBeGreaterThan(0);
      expect(route.nextStep.length).toBeGreaterThan(0);
    }
  });
});
