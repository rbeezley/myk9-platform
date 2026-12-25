import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { useCanOpenClubPayments } from '@/features/payments/useCanOpenClubPayments';
import { cn } from '@/lib/utils';

import {
  PUBLISH_REQUIREMENTS_ANCHOR,
  publishBlockerActionLabel,
  requirementActionLabel,
  savedShowBlockerHref,
  splitRequirementMessage,
} from './publishAttention';
import {
  publishBlockerAside,
  publishBlockerSentence,
  publishBlockerWaitingText,
} from './publishBlockers';
import { blockerHint } from './blockerHint';
import type { PublishAttention } from './usePublishAttention';
import { useClubAdminEmail } from './useClubAdminEmail';

const ACTION_CLASS =
  'inline-flex min-h-11 max-w-full shrink-0 items-center justify-center rounded-md border border-foreground/40 bg-background px-4 text-center text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const LIST_CLASS = 'divide-y rounded-xl border bg-card';
const ROW_CLASS = 'flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2';

function Row({
  tone,
  line,
  hint,
  action,
}: {
  tone: 'required' | 'registry' | 'unknown';
  line: string;
  hint?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <li className={ROW_CLASS}>
      <span className="flex min-w-0 flex-1 basis-60 items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            'mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full border-2',
            tone === 'required' && 'border-destructive bg-destructive',
            tone === 'registry' && 'border-warning bg-warning/20',
            tone === 'unknown' && 'border-muted-foreground'
          )}
        />
        <span className="text-sm">
          <span className="font-medium">{line}</span>
          {hint ? <span className="block text-muted-foreground">{hint}</span> : null}
        </span>
      </span>
      {action}
    </li>
  );
}

function RequiredGroup({ publish }: { publish: PublishAttention }) {
  const { show, required } = publish;
  const canOpenPayments = useCanOpenClubPayments(show.clubId);
  const waitsOnClubAdmin = required.blockers.some(
    blocker => blocker.key === 'payouts_not_enabled' && blocker.waitingOn === 'club_admin'
  );
  const clubAdminEmail = useClubAdminEmail(
    show.id,
    show.clubId,
    waitsOnClubAdmin && !canOpenPayments
  );

  if (required.state !== 'ready') {
    // Grey, never red, while the server has not answered: nothing is known to block (Codex).
    const message =
      required.state === 'checking'
        ? 'Checking what blocks publishing…'
        : required.state === 'offline'
          ? "Publishing hasn't been checked yet."
          : 'Could not check what blocks publishing.';
    const hint =
      required.state === 'offline' ? 'myK9Show checks again when you reconnect.' : undefined;
    return (
      <section aria-labelledby="publish-required-title" className="space-y-2">
        <h2 id="publish-required-title" className="text-sm font-semibold text-muted-foreground">
          {required.state === 'checking'
            ? 'Required to publish'
            : 'Required to publish: not checked yet'}
        </h2>
        <ul className={LIST_CLASS}>
          <Row
            tone="unknown"
            line={message}
            hint={hint}
            action={
              required.state === 'failed' ? (
                <Button variant="outline" className="min-h-11" onClick={required.retry}>
                  Try again
                </Button>
              ) : undefined
            }
          />
        </ul>
      </section>
    );
  }
  if (required.blockers.length === 0) return null;

  return (
    <section aria-labelledby="publish-required-title" className="space-y-2">
      <h2 id="publish-required-title" className="text-sm font-semibold text-destructive">
        Required to publish ({required.blockers.length})
      </h2>
      <ul className={LIST_CLASS}>
        {required.blockers.map(blocker => {
          const sentence = publishBlockerSentence(blocker);
          const href = savedShowBlockerHref(blocker, show.id, show.clubId, canOpenPayments);
          const named =
            blocker.key === 'payouts_not_enabled' && blocker.waitingOn === 'club_admin'
              ? clubAdminEmail
              : undefined;
          const waiting = publishBlockerWaitingText(blocker, canOpenPayments, named);
          const label = publishBlockerActionLabel(blocker);
          const aside = publishBlockerAside(blocker);
          return (
            <Row
              key={blocker.key}
              tone="required"
              line={sentence}
              hint={blockerHint(waiting, named, aside)}
              action={
                href ? (
                  <Link to={href} aria-label={`${label}: ${sentence}`} className={ACTION_CLASS}>
                    {label}
                  </Link>
                ) : undefined
              }
            />
          );
        })}
      </ul>
    </section>
  );
}

function RegistryGroup({ publish }: { publish: PublishAttention }) {
  const { registryItems, registry, isDraft } = publish;
  if (registryItems.length === 0) return null;
  const name = registry ?? 'Registry';
  return (
    <section aria-labelledby="publish-registry-title" className="space-y-2">
      <div>
        <h2 id="publish-registry-title" className="text-sm font-semibold text-warning">
          {isDraft ? `${name} requirements` : `${name} still needs`} ({registryItems.length})
        </h2>
        {isDraft && (
          <p className="text-sm text-muted-foreground">
            These items won&apos;t prevent you from publishing.
          </p>
        )}
      </div>
      <ul className={LIST_CLASS}>
        {registryItems.map(item => {
          const { line, hint } = splitRequirementMessage(item.message);
          const label = requirementActionLabel(item.id);
          return (
            <Row
              key={item.key}
              tone="registry"
              line={line}
              hint={hint}
              action={
                item.href ? (
                  <Link
                    to={item.href}
                    // The event number opens over this tab (MYK9-3585): a pushed entry would leave
                    // two of it, and Back would seem to do nothing.
                    replace={item.id === 'eventNumber'}
                    aria-label={`${label}: ${item.message}`}
                    className={ACTION_CLASS}
                  >
                    {label}
                  </Link>
                ) : undefined
              }
            />
          );
        })}
      </ul>
    </section>
  );
}

/**
 * MYK9-3285: the publish blockers and the registry's premium requirements, on the Needs Attention
 * tab (they left Show Desk's "Before you publish" box). Required rows first, red; registry rows
 * after, amber, saying plainly they never stop publishing. Nothing is drawn when both are empty.
 */
export function PublishAttentionGroups({ publish }: { publish: PublishAttention }) {
  const ref = useRef<HTMLDivElement>(null);
  const wantedByLink = useLocation().hash === `#${PUBLISH_REQUIREMENTS_ANCHOR}`;
  const requiredShows =
    publish.isDraft && (publish.required.state !== 'ready' || publish.required.blockers.length > 0);
  const shows = requiredShows || publish.registryItems.length > 0;
  // The lists may arrive after the page: scroll once they are there, not only on the first paint.
  useEffect(() => {
    if (wantedByLink && shows) ref.current?.scrollIntoView?.({ block: 'start' });
  }, [wantedByLink, shows]);

  if (!shows) return null;
  return (
    <div
      ref={ref}
      id={PUBLISH_REQUIREMENTS_ANCHOR}
      data-testid="publish-requirements"
      className="scroll-mt-20 space-y-4"
    >
      {publish.isDraft && <RequiredGroup publish={publish} />}
      <RegistryGroup publish={publish} />
    </div>
  );
}
