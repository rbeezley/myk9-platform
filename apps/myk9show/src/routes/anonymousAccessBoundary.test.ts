import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ANONYMOUS_PUBLIC_ROUTE_POLICY } from './anonymousAccessBoundary';

const routeSource = [
  readFileSync(resolve(__dirname, 'publicRoutes.tsx'), 'utf8'),
  readFileSync(resolve(__dirname, '../router.tsx'), 'utf8'),
].join('\n');

function routeBlock(path: string): string {
  const escapedPath = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (
    routeSource.match(
      new RegExp(`path="${escapedPath}"[\\s\\S]*?(?=\\n\\s*<Route|\\n\\s*</>)`)
    )?.[0] ?? ''
  );
}

describe('anonymous access boundary', () => {
  it('pins the deliberate anonymous route set and its reason for existence', () => {
    expect(ANONYMOUS_PUBLIC_ROUTE_POLICY).toEqual([
      { path: '/shows', reason: 'Show discovery for prospective exhibitors.' },
      { path: '/shows/:id', reason: 'Show premium and offered-classes preview.' },
      {
        path: '/shows/:showId/trials/:trialId/classes/:classId/results',
        reason: 'Released public results share link.',
      },
      { path: '/clubs', reason: 'Club discovery; this is not personal entry data.' },
      { path: '/clubs/:id', reason: 'Public club profile and discovery.' },
      { path: '/tv/:showId', reason: 'Venue TV run-order display.' },
      { path: '/sign-in', reason: 'Authentication entry point.' },
      { path: '/sign-up', reason: 'Account creation entry point.' },
      { path: '/terms', reason: 'Public legal disclosure.' },
      { path: '/privacy', reason: 'Public legal disclosure.' },
      { path: '/sms', reason: 'Public SMS opt-in disclosure.' },
      { path: '/fees', reason: 'Shareable service-fee explanation.' },
      { path: '/about', reason: 'Public About page linked from both footers.' },
      { path: '/help/credentials', reason: 'Public sign-in recovery help.' },
      { path: '/unfollow', reason: 'Stop-alerts link from a club follow email; works signed out.' },
    ]);
  });

  it('keeps entry-bearing trial and class routes behind the boundary', () => {
    // MYK9-789: Trial Details is account-only, so a ringside passcode session
    // is sent to sign-in too, on both paths that render it.
    expect(routeBlock('/shows/:showId/trials/:trialId')).toContain('<ProtectedRoute accountOnly>');
    expect(routeBlock('/trials/:trialId')).toContain('<ProtectedRoute accountOnly>');
    expect(routeBlock('/shows/:showId/trials/:trialId/classes/:classId')).toContain(
      '<ProtectedRoute>'
    );
    expect(routeBlock('/shows/:showId/trials/:trialId/classes/:classId/results')).not.toContain(
      '<ProtectedRoute>'
    );
  });

  it('sends a ringside passcode session from Find your club to sign-in (MYK9-2568)', () => {
    // A passcode session has no person row, so the membership request would fail.
    expect(routeBlock('/request-access')).toContain('<ProtectedRoute accountOnly>');
  });

  it('keeps every documented anonymous route represented in the route tree', () => {
    for (const { path } of ANONYMOUS_PUBLIC_ROUTE_POLICY) {
      expect(routeBlock(path), `missing route block for ${path}`).not.toBe('');
    }
  });
});
