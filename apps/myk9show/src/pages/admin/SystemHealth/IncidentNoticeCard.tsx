/**
 * System health's way to post or clear the show-day incident notice (MYK9-2401). It is a link
 * to the "Publish status page" workflow on GitHub (owner choice, 2026-12-22: no token in the
 * app). Rendered in the board's loading, error and loaded states: an incident is exactly when
 * the health read may fail.
 */
import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { PUBLISH_WORKFLOW_URL, STATUS_PAGE_URL } from '@/features/incident-notice/incidentStatus';
import { BoardCard, Eyebrow } from './HealthBoardPrimitives';

function OutLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary underline underline-offset-4"
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      {children}
      <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
    </a>
  );
}

export function IncidentNoticeCard() {
  return (
    <BoardCard>
      <Eyebrow>Show-day incident</Eyebrow>
      <p className="mt-2 text-sm text-muted-foreground">
        On GitHub, choose Run workflow. The message is public, so leave out names.
      </p>
      <OutLink href={PUBLISH_WORKFLOW_URL}>Post or clear the notice</OutLink>
      <br />
      <OutLink href={STATUS_PAGE_URL}>Open the public status page</OutLink>
    </BoardCard>
  );
}
