import { useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AlertCircle, Copy, Link, Loader2, Printer } from 'lucide-react';
import type { ShowPasscodes } from '@myk9/core';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { notifications } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { friendlyDbError, isPermissionDbError } from '@/utils/friendlyDbError';
import { getAtShowUrl } from '@/utils/passcodes';
import { JudgeNewCodeButton } from './JudgeNewCodeButton';
import { PrintCodeSheetButton } from './PrintCodeSheetButton';
import { RegenerateButton } from './RegenerateCodesButton';
import { printShowAccessSlip } from './printShowAccessSlip';
import { SignInPauseNotice } from './SignInPauseNotice';
import { rowsFromProvidedPasscodes, rowsFromRetrievedCodes } from './accessCodeRows';
import { useShowAccessCodes } from './useShowAccessCodes';

interface ShowAccessCodesCardProps {
  showId: string;
  showName?: string;
  showDate?: string;
  /** Last day of the show, for the printed code sheet. */
  showEndDate?: string;
  /** If provided, only rows whose role is in this array are shown. Defaults to all roles. */
  visibleRoles?: string[];
  /**
   * Authoritative server-generated plaintexts from insert_show_passcodes /
   * regenerate_show_passcodes. When provided these are displayed verbatim —
   * they match the persisted show_passcodes hash/ciphertext pair.
   *
   * The previous version of this component fell back to deriving codes
   * from the show UUID when no `passcodes` prop was passed. That fallback
   * is gone: migration 20260526013506_show_passcodes_backfill provisions
   * a full set of random hashed codes for every existing show, and the
   * validate-passcode Edge Function refuses to legacy-validate any show
   * that has show_passcodes rows. The derived codes therefore no longer
   * authenticate, so showing them to a secretary would distribute
   * non-working codes. When `passcodes` is absent the card defers to the
   * `canRegenerate` flag — see below.
   */
  passcodes?: ShowPasscodes | null;
  /** A plain-language passcode generation failure from the show-creation flow. */
  initialError?: string | null;
  /**
   * Loads the server-authorized role projection into component-local memory.
   * The server derives roles from the current account; this prop is only a
   * placement/loading signal and never an authorization decision.
   */
  canLoadCodes?: boolean;
  /**
   * When `true` AND no `passcodes` prop is supplied, the card renders a
   * confirm-gated "Generate new codes" CTA that invokes
   * regenerate_show_passcodes. When `false` (default), the empty state
   * renders nothing — preventing the destructive regeneration UI from
   * appearing on public-facing surfaces (e.g., the Show Overview tab for
   * non-managers, where `visibleRoles` is filtering to exhibitor-only
   * but the empty state would otherwise short-circuit that filter).
   *
   * Note this is a UX-placement signal, not an authorization check. The
   * `regenerate_show_passcodes` RPC enforces its own RBAC server-side
   * (site_admin / club_admin / trial_secretary). Passing
   * `canRegenerate={true}` from a route that is already RBAC-gated to
   * the right roles is correct; passing it from a public/overview
   * surface is not.
   */
  canRegenerate?: boolean;
  /**
   * The card sits inside a tool panel that already titles it "Access codes" (MYK9-3253): keep the
   * card's own title for screen readers only, so the panel shows one title.
   */
  inPanel?: boolean;
  /** Said in place of nothing when a viewer who cannot regenerate has no codes. */
  emptyText?: string;
}

type RegenerateRpcRow = {
  admin: string;
  judge: string | null;
  steward: string;
  exhibitor: string;
};

type RegenerationState = 'idle' | 'generating' | 'success';

export function ShowAccessCodesCard({ showId, ...props }: ShowAccessCodesCardProps) {
  return (
    <>
      {props.canRegenerate && <SignInPauseNotice key={`pause-${showId}`} showId={showId} />}
      <ShowAccessCodesCardForShow key={showId} showId={showId} {...props} />
    </>
  );
}

function ShowAccessCodesCardForShow({
  showId,
  showName,
  showDate,
  showEndDate,
  visibleRoles,
  passcodes: providedPasscodes,
  initialError = null,
  canLoadCodes = false,
  canRegenerate = false,
  inPanel = false,
  emptyText,
}: ShowAccessCodesCardProps) {
  const title = (
    <CardTitle className={inPanel ? 'sr-only' : undefined}>Show Access Codes</CardTitle>
  );
  // The non-judge codes a regeneration returned. They are only the fallback if the re-read
  // below fails: neither RPC returns a judge code, so the re-read is what lists the judges.
  const [generatedPasscodes, setGeneratedPasscodes] = useState<ShowPasscodes | null>(null);
  const [regenerated, setRegenerated] = useState(false);
  const fetchEnabled = canLoadCodes || regenerated;
  const access = useShowAccessCodes(showId, fetchEnabled);
  const loadState = access.state;
  const loadError = access.error;
  const retrievedCodes = access.codes;
  const [regenerationState, setRegenerationState] = useState<RegenerationState>('idle');
  const [regenerationError, setRegenerationError] = useState<string | null>(initialError);
  // Could pressing the button again plausibly work? A show-creation failure
  // (initialError) is transient and keeps the retry advice; a refusal is not.
  const [regenerationErrorRetryable, setRegenerationErrorRetryable] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [judgeCodeError, setJudgeCodeError] = useState<string | null>(null);
  const qrContainerRef = useRef<HTMLDivElement>(null);

  // The wizard's plaintexts are the interim set. Once the server list is read it replaces them
  // (that read has the judge rows), and after a regeneration the old set is never shown again,
  // so revoked codes cannot be redistributed.
  const readFromServer = fetchEnabled && loadState === 'loaded';
  const passcodes = readFromServer
    ? null
    : regenerated
      ? loadState === 'error'
        ? generatedPasscodes
        : null
      : (providedPasscodes ?? null);
  const awaitingCodes = !passcodes && fetchEnabled && !readFromServer;
  const isRegenerating = regenerationState === 'generating';

  async function copyToClipboard(text: string) {
    await navigator.clipboard.writeText(text);
    notifications.success('Copied to clipboard.');
  }

  async function handleRegenerate() {
    if (isRegenerating) return;

    setRegenerationState('generating');
    setRegenerationError(null);
    setRegenerationErrorRetryable(true);
    try {
      const { data, error } = await (
        supabase.rpc as unknown as (
          fn: string,
          args: Record<string, unknown>
        ) => Promise<{ data: RegenerateRpcRow[] | null; error: { message: string } | null }>
      )('regenerate_show_passcodes', { p_show_id: showId });

      if (error || !data || data.length === 0) {
        const message = friendlyDbError(error, 'Could not generate new codes. Please try again.');
        setRegenerationErrorRetryable(!isPermissionDbError(error));
        setRegenerationError(message);
        notifications.error(message);
        return;
      }

      const row = data[0]!;
      setGeneratedPasscodes({
        admin: row.admin,
        judge: null,
        steward: row.steward,
        exhibitor: row.exhibitor,
      });
      setRegenerated(true);
      access.reload();
      setRegenerationState('success');
      notifications.success('New codes generated and saved.');
    } catch (error) {
      const message = friendlyDbError(error, 'Could not generate new codes. Please try again.');
      setRegenerationErrorRetryable(!isPermissionDbError(error));
      setRegenerationError(message);
      notifications.error(message);
    } finally {
      setRegenerationState(current => (current === 'generating' ? 'idle' : current));
      setConfirmOpen(false);
    }
  }

  function printSlip(exhibitorCode: string) {
    printShowAccessSlip({
      exhibitorCode,
      qrMarkup: qrContainerRef.current?.innerHTML ?? '',
      ...(showName ? { showName } : {}),
      ...(showDate ? { showDate } : {}),
    });
  }

  const unfilteredRows = passcodes
    ? rowsFromProvidedPasscodes(passcodes)
    : rowsFromRetrievedCodes(retrievedCodes);
  const rows = visibleRoles
    ? unfilteredRows.filter(row => visibleRoles.includes(row.role))
    : unfilteredRows;
  const hasJudgeCodes = rows.some(row => row.role === 'Judge' && row.personId);

  const regenerationDialog = canRegenerate ? (
    <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Replace every code?</AlertDialogTitle>
          <AlertDialogDescription>
            Everyone using a code at {showName ?? 'this show'} is locked out until you give them a
            new one. Printed sheets, slips and flyer QR codes stop working.
          </AlertDialogDescription>
          {hasJudgeCodes && (
            <p className="text-sm text-muted-foreground">
              <strong className="block">Only one judge&apos;s code to change?</strong>
              Cancel and tap New code next to their name.
            </p>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isRegenerating}>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={handleRegenerate} disabled={isRegenerating}>
            {isRegenerating ? 'Replacing…' : 'Replace every code'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ) : null;

  // "Try again" is only honest when it could work. On a refusal the same press
  // fails identically, and retry advice reads as "you mis-clicked" rather than
  // "this show is not yours to change".
  const regenerationErrorAlert = regenerationError ? (
    <Alert variant="destructive">
      <AlertCircle className="h-4 w-4" />
      <AlertTitle>
        {regenerationErrorRetryable
          ? 'Access codes were not generated'
          : 'Access codes were not changed'}
      </AlertTitle>
      <AlertDescription>
        {regenerationError}
        {regenerationErrorRetryable
          ? ' Use the button below to try again.'
          : ' Ask this show’s secretary or a club admin to generate them.'}
      </AlertDescription>
    </Alert>
  ) : null;

  if (awaitingCodes && (loadState === 'idle' || loadState === 'loading')) {
    return (
      <Card>
        <CardHeader>
          {title}
          <CardDescription>Loading the codes available to your show role.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading access codes…
          </div>
        </CardContent>
      </Card>
    );
  }

  if (awaitingCodes && loadState === 'error') {
    return (
      <Card>
        <CardHeader>
          {title}
          <CardDescription>Your current codes are still active.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Couldn't load show access codes</AlertTitle>
            <AlertDescription>{loadError ?? 'Try again when you are connected.'}</AlertDescription>
          </Alert>
          <Button variant="outline" onClick={access.reload}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  const hasLegacyRows =
    !passcodes && readFromServer && retrievedCodes.some(row => !row.recoverable || !row.passcode);

  if (rows.length === 0 && hasLegacyRows) {
    return (
      <Card>
        <CardHeader>
          {title}
          <CardDescription>
            {canRegenerate
              ? 'These codes were created before saved display was available. Their original values cannot be recovered.'
              : 'These codes were created before saved display was available. Ask the show secretary for the current codes.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {regenerationErrorAlert}
          {canRegenerate && (
            <>
              <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <p>
                  Generate one replacement set and redistribute it. Future visits will display those
                  codes without another reset.
                </p>
              </div>
              <RegenerateButton
                isRegenerating={isRegenerating}
                onClick={() => setConfirmOpen(true)}
                label="Generate replacement codes"
              />
            </>
          )}
          {regenerationDialog}
        </CardContent>
      </Card>
    );
  }

  if (rows.length === 0) {
    if (!canRegenerate) {
      return emptyText ? <p className="text-sm text-muted-foreground">{emptyText}</p> : null;
    }
    return (
      <Card>
        <CardHeader>
          {title}
          <CardDescription>No access codes are available for this show yet.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {regenerationErrorAlert}
          <RegenerateButton isRegenerating={isRegenerating} onClick={() => setConfirmOpen(true)} />
          {regenerationDialog}
        </CardContent>
      </Card>
    );
  }

  const exhibitorCode = rows.find(row => row.role === 'Exhibitor')?.code;
  const exhibitorUrl = exhibitorCode ? getAtShowUrl(exhibitorCode) : null;

  return (
    <Card>
      <CardHeader>
        {title}
        <CardDescription>
          {regenerationState === 'success'
            ? 'New access codes were generated and saved. They will remain available here until you regenerate them.'
            : 'These are the current codes available to your show role. Enter one at myk9show.com/at-show to open this show on any device.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {regenerationErrorAlert}
        {judgeCodeError && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>New code was not generated</AlertTitle>
            <AlertDescription>{judgeCodeError}</AlertDescription>
          </Alert>
        )}
        {regenerationState === 'success' && (
          <p className="text-sm text-success" role="status" aria-live="polite">
            Access codes are ready to share.
          </p>
        )}
        {regenerated && loadState === 'error' && (
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Judge codes could not be loaded</AlertTitle>
            <AlertDescription>
              The new codes were saved. Close this card and open it again to see each judge&apos;s
              code.
            </AlertDescription>
          </Alert>
        )}
        {hasLegacyRows && (
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Some codes cannot be displayed</AlertTitle>
            <AlertDescription>
              {canRegenerate
                ? 'They predate saved display. Generate one replacement set to make every code available on future visits.'
                : 'Ask the show secretary for the remaining codes.'}
            </AlertDescription>
          </Alert>
        )}
        {canRegenerate && showDate && rows.some(row => row.role === 'Admin') && (
          <PrintCodeSheetButton {...{ showId, showName, showDate, showEndDate }} />
        )}
        {/* Hidden QR SVG used by printSlip */}
        {exhibitorUrl && (
          <div ref={qrContainerRef} className="hidden">
            <QRCodeSVG value={exhibitorUrl} size={80} />
          </div>
        )}

        {rows.map(({ key, role, label, code, personId }) => (
          <div key={key} className="rounded-lg border p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="min-w-16 text-sm font-medium">{label}</span>
                <code className="rounded bg-muted px-2 py-1 font-mono text-sm tracking-wider">
                  {code}
                </code>
              </div>
              {/* size="icon-lg" (44px square). An icon-only copy control on a
                  card is not a dense grid, and this is the only way to get the
                  passcode out of the app (docs/INTENT.md § 3). */}
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label={`Copy ${label} code`}
                onClick={() => copyToClipboard(code)}
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            {canRegenerate && role === 'Judge' && personId && (
              <div className="flex gap-2">
                <JudgeNewCodeButton
                  showId={showId}
                  personId={personId}
                  judgeName={label}
                  onError={setJudgeCodeError}
                  onReplaced={() => {
                    setJudgeCodeError(null);
                    access.reload();
                  }}
                />
              </div>
            )}
            {role === 'Exhibitor' && exhibitorUrl && (
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="touch"
                  className="gap-1.5 text-xs"
                  onClick={() => copyToClipboard(exhibitorUrl)}
                >
                  <Link className="h-3 w-3" />
                  Copy link
                </Button>
                <Button
                  variant="outline"
                  size="touch"
                  className="gap-1.5 text-xs"
                  onClick={() => printSlip(code)}
                >
                  <Printer className="h-3 w-3" />
                  Print slip
                </Button>
              </div>
            )}
          </div>
        ))}
        {canRegenerate && (
          <RegenerateButton
            isRegenerating={isRegenerating}
            onClick={() => setConfirmOpen(true)}
            variant="outline"
          />
        )}
        {regenerationDialog}
      </CardContent>
    </Card>
  );
}
