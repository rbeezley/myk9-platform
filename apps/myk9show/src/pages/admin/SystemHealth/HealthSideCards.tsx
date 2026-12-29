/** System health's side cards: what the checks can prove, and who wrote them. */
import {
  coverageForCheck,
  HEALTH_COVERAGE_SURFACES,
} from '@/features/admin-system-health/healthCoverage';
import { cn } from '@/lib/utils';
import { BoardCard, Eyebrow } from './HealthBoardPrimitives';

export function CoverageCard({
  unprovableChecks,
}: {
  unprovableChecks: Array<{ key: string; label: string }>;
}) {
  const unmonitoredCount = HEALTH_COVERAGE_SURFACES.filter(
    surface => surface.verificationLevel === 'none'
  ).length;
  const visibleSurfaces = HEALTH_COVERAGE_SURFACES.filter(
    surface => surface.verificationLevel !== 'full' || !surface.checkKey
  );
  const runtimeUnprovableChecks = unprovableChecks
    .map(check => ({ check, coverage: coverageForCheck(check.key) }))
    .filter(({ coverage }) => !coverage || coverage.verificationLevel === 'full');

  return (
    <BoardCard>
      <Eyebrow>Coverage</Eyebrow>
      <p className="mt-2 text-sm text-foreground">What the platform can and can&apos;t prove.</p>

      {runtimeUnprovableChecks.map(({ check, coverage }) => (
        <p key={check.key} className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {coverage
            ? `${coverage.label} — this run did not collect enough evidence to confirm success.`
            : `${check.label} — this page does not have enough evidence to confirm success.`}
        </p>
      ))}

      <ul className="mt-3 space-y-1">
        {visibleSurfaces.map(surface => (
          <li key={surface.label} className="text-sm text-muted-foreground">
            <span
              aria-hidden
              className={cn(
                'mr-1.5 inline-block size-[6px] rounded-full align-middle',
                surface.verificationLevel === 'full'
                  ? 'bg-success'
                  : surface.verificationLevel === 'dispatch-only'
                    ? 'bg-warning'
                    : 'bg-muted-foreground'
              )}
            />
            {surface.label} — {surface.detail}
          </li>
        ))}
      </ul>

      <p className="mt-3 border-t border-border pt-2.5 font-mono text-sm text-muted-foreground">
        {unmonitoredCount} of {HEALTH_COVERAGE_SURFACES.length} surfaces unmonitored
      </p>
    </BoardCard>
  );
}

/**
 * The migrations check reports "latest <version> (N applied)". Environment wants
 * the version alone — echoing the whole detail string would print the same
 * sentence twice on one screen, in two places that could later drift apart.
 */
function migrationVersion(detail: string | null): string | null {
  if (!detail) return null;
  return /latest (\S+)/.exec(detail)?.[1] ?? null;
}

export function EnvironmentCard({
  source,
  migrationsDetail,
}: {
  source: string;
  migrationsDetail: string | null;
}) {
  const version = migrationVersion(migrationsDetail);
  const displaySource = source.startsWith('cron-health-check:manual:')
    ? 'cron-health-check (Run now)'
    : source;
  return (
    <BoardCard>
      <Eyebrow>Environment</Eyebrow>
      <dl className="mt-2 space-y-2 text-xs">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Written by</dt>
          <dd className="font-mono text-foreground">{displaySource || 'unknown'}</dd>
        </div>
        {version && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Migration</dt>
            <dd className="break-all font-mono text-foreground">{version}</dd>
          </div>
        )}
      </dl>
    </BoardCard>
  );
}
