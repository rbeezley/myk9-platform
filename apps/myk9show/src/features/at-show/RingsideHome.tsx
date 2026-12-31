/**
 * RingsideHome — the signed-in landing for the bare `/at-show` route when there
 * is NOT a single live show with nothing else to choose (zero live, several, or
 * live plus upcoming — MYK9-1086). Presents the
 * user's live + upcoming shows as cards that deep-link into ringside, an empty
 * state when there are none, and a passcode affordance for at-venue staff.
 *
 * Full-screen + self-contained (the `/at-show` route renders chromeless, outside
 * the app sidebar). INTENT: no dead ends — even with nothing live, there's a way
 * back and a passcode path forward.
 */

import { ArrowLeft, ChevronRight, KeyRound, Radio } from 'lucide-react';
import { Link } from 'react-router-dom';
import { JudgeReadBlocked } from '@/pages/judge/JudgeReadBlocked';
import type { RingsideShowRef } from './ringsideEntryResolver';
import type { RingsideEntryShows } from './useRingsideEntryShows';
import { ringsideShowDetailLine } from './ringsideShowDetails';

interface RingsideHomeProps {
  liveShows: RingsideShowRef[];
  upcomingShows: RingsideShowRef[];
  identity: RingsideEntryShows['identity'];
  /** An anonymous passcode session: its show is not in these lists, so never say there is none. */
  passcodeSession: boolean;
  /** The show that passcode was for, so they can reopen it with no signal (MYK9-3853). */
  passcodeShow?: RingsideShowRef | undefined;
  /** Reveal the passcode entry flow (reuses SmartSignInPage in the parent). */
  onEnterPasscode: () => void;
}

/** Generic label for a (rare) judge-only show whose name didn't resolve. */
function showLabel(show: RingsideShowRef): string {
  return show.showName ?? 'Your assigned show';
}

// INTENT: the live show is the one thing an exhibitor scans for. It reuses the My Shows
// "Show day is here" treatment (success tint + border) and says LIVE in words, so
// color is never the only cue. Upcoming rows stay neutral. Names wrap to two lines
// and the place line sits under them so two live shows are never mistaken for each other.
function ShowCard({ show }: { show: RingsideShowRef }) {
  const isLive = show.phase === 'live';
  const detail = ringsideShowDetailLine(show);
  return (
    <Link
      to={`/at-show/${show.showId}`}
      className={
        isLive
          ? 'flex min-h-14 items-center justify-between gap-3 rounded-lg border border-success/40 bg-success/10 p-4 text-left transition-colors hover:border-success focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'
          : 'flex min-h-14 items-center justify-between gap-3 rounded-lg border border-input bg-background p-4 text-left transition-colors hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'
      }
    >
      <span className="min-w-0">
        {isLive && (
          <span className="mb-0.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-success">
            <span className="h-2 w-2 rounded-full bg-success" aria-hidden />
            Live
          </span>
        )}
        <span
          className={`line-clamp-2 break-words ${
            isLive ? 'font-semibold text-success' : 'font-medium text-foreground'
          }`}
        >
          {showLabel(show)}
        </span>
        {detail && (
          <span className={`block text-sm ${isLive ? 'text-foreground' : 'text-muted-foreground'}`}>
            {detail}
          </span>
        )}
      </span>
      <ChevronRight
        className={`h-5 w-5 shrink-0 ${isLive ? 'text-success' : 'text-muted-foreground'}`}
        aria-hidden
      />
    </Link>
  );
}

/** Says why entries and assignments are missing when there is no person to read for. */
function identityNotice({ problem, retry, retrying }: RingsideEntryShows['identity']) {
  if (problem === 'missing') {
    return {
      title: 'No person record for this account',
      body: "Your account isn't linked to a person record, so your entries and ring assignments can't be shown. Contact support if this looks wrong.",
      retrying: false,
    };
  }
  if (problem === 'failed') {
    return {
      title: "We couldn't check your entries and assignments",
      body: retry
        ? 'Some of your shows may be missing. Check your connection and try again.'
        : "You're offline, so some of your shows may be missing until you reconnect.",
      retry,
      retrying,
    };
  }
  return null;
}

export function RingsideHome({
  liveShows,
  upcomingShows,
  identity,
  passcodeSession,
  passcodeShow,
  onEnterPasscode,
}: RingsideHomeProps) {
  const hasShows = liveShows.length > 0 || upcomingShows.length > 0 || Boolean(passcodeShow);
  const notice = identityNotice(identity);
  // With a notice up, or on a passcode session, "nothing is running" would be a claim
  // nobody checked.
  const emptyForSure = !hasShows && !notice && !passcodeSession;
  const subtitle = hasShows
    ? 'Select your show'
    : emptyForSure
      ? "You're signed in — nothing is running yet."
      : passcodeSession
        ? 'Enter your show passcode to get back to your show. You need a connection to do it.'
        : null;

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Radio className="h-6 w-6" aria-hidden />
          </span>
          <h1 className="text-2xl font-bold text-foreground">Ringside</h1>
          {subtitle && <p className="mt-1 text-muted-foreground">{subtitle}</p>}
        </div>

        {passcodeShow && (
          <div className="mb-6">
            <ShowCard show={passcodeShow} />
          </div>
        )}

        {liveShows.length > 0 && (
          <section className="mb-6" aria-labelledby="ringside-live-heading">
            <h2
              id="ringside-live-heading"
              className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Live now
            </h2>
            <div className="space-y-2">
              {liveShows.map(show => (
                <ShowCard key={show.showId} show={show} />
              ))}
            </div>
          </section>
        )}

        {upcomingShows.length > 0 && (
          <section className="mb-6" aria-labelledby="ringside-upcoming-heading">
            <h2
              id="ringside-upcoming-heading"
              className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Coming up
            </h2>
            <div className="space-y-2">
              {upcomingShows.map(show => (
                <ShowCard key={show.showId} show={show} />
              ))}
            </div>
          </section>
        )}

        {/* Below the lists, so a live show stays the first thing on a phone. */}
        {notice && <JudgeReadBlocked {...notice} />}

        {emptyForSure && (
          <div className="mb-6 rounded-lg border border-dashed border-input bg-background p-6 text-center text-muted-foreground">
            Shows you&apos;ve entered and rings you&apos;re assigned to appear here on their own —
            there is nothing to sign in to.
          </div>
        )}

        {/* Passcode path — for anyone physically at a show that isn't tied to
            their account: a volunteer stewarding a show they aren't entered in,
            or staff on a borrowed device (QR / secretary-issued passcode).
            Reuses the shared SmartSignInPage flow in the parent. */}
        {/* Secondary on purpose: staff still find it, exhibitors' eyes go to the shows. */}
        <button
          type="button"
          onClick={onEnterPasscode}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <KeyRound className="h-4 w-4" aria-hidden />
          Enter a show passcode
        </button>
        {!passcodeSession && (
          <p className="mt-1 text-center text-sm text-muted-foreground">
            For staff working another show.
          </p>
        )}

        <div className="mt-6 text-center">
          <Link
            to="/"
            className="inline-flex items-center gap-1 text-sm text-primary hover:underline focus:outline-none focus:ring-2 focus:ring-ring rounded"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back to dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
