declare const routeBrand: unique symbol;
declare const externalBrand: unique symbol;
type InternalRoute = string & { readonly [routeBrand]: true };
type ApprovedExternalUrl = string & { readonly [externalBrand]: true };
export type RemediationTarget =
  { kind: 'route'; href: InternalRoute } | { kind: 'external'; href: ApprovedExternalUrl };

export const DATABASE_ACCESS_RUNBOOK =
  'https://github.com/rbeezley/myk9-platform/blob/main/docs/operations/START-HERE.md';

const HEALTH_CHECK_RUNBOOKS =
  'https://github.com/rbeezley/myk9-platform/blob/main/docs/operations/health-check-runbooks.md';

/** The checks that have a section in docs/operations/health-check-runbooks.md. */
const RUNBOOK_SECTION_KEYS: ReadonlySet<string> = new Set([
  'background_jobs',
  'migrations',
  'class_results_push',
  'platform_settings_singleton',
  'probe',
]);

const APPROVED_EXTERNAL_URLS: ReadonlySet<string> = new Set([
  DATABASE_ACCESS_RUNBOOK,
  ...[...RUNBOOK_SECTION_KEYS].map(key => `${HEALTH_CHECK_RUNBOOKS}#${key}`),
]);

/** Link to one check's section of the health check runbooks. */
export function runbookSectionTarget(checkKey: string): RemediationTarget {
  if (!RUNBOOK_SECTION_KEYS.has(checkKey)) throw new Error('No runbook section for this check');
  return externalTarget(`${HEALTH_CHECK_RUNBOOKS}#${checkKey}`);
}

export function routeTarget(href: string): RemediationTarget {
  if (
    !/^\/(?!\/)/.test(href) ||
    /[\\\s]/.test(href) ||
    [...href].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
  ) {
    throw new Error('Remediation route must be an internal absolute path');
  }
  return { kind: 'route', href: href as InternalRoute };
}

export function externalTarget(href: string): RemediationTarget {
  // Only owner-approved public operator destinations belong in this registry.
  if (!APPROVED_EXTERNAL_URLS.has(href)) throw new Error('Unapproved remediation URL');
  return { kind: 'external', href: href as ApprovedExternalUrl };
}
