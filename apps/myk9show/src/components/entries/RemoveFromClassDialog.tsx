/**
 * MYK9-632: the exhibitor's two ways out of a class, told honestly.
 *
 * Replaces `PullConfirmDialog`, which was titled "Pull from class?", said in its
 * body "Are you sure you want to withdraw…", promised "the entry fee will not be
 * refunded", and then wrote `entry_status = 'withdrawn'` — three different
 * stories about one click, on the money path.
 *
 * INTENT: an exhibitor is never asked to guess which word the app means. The
 * chooser states what each act IS and what it does to the fee before anything is
 * clicked, and no screen here says "pull" in one place and "withdraw" in
 * another. A withdrawal reason is picked from THIS registry's list, never typed.
 *
 * Presentational and self-contained: the caller owns the write. Three steps in
 * one dialog (choose → reason, for a withdrawal → confirm) so the exhibitor can
 * back out at any point without the card underneath changing.
 */
import { useRef, useState } from 'react';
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
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { getWithdrawalPolicy } from '@/features/registries';
import { WithdrawalPolicyDisclosure } from '@/features/payments/WithdrawalPolicyDisclosure';
import type { RemoveFromClassKind, WithdrawalReasonCode } from '@/features/registries';
import { registryResolutionKey, type ShowRegistryResolution } from './useShowRegistryId';

/**
 * Said while the show's rulebook is still being looked up. Withdraw is closed
 * rather than guessed: the reasons ARE the rulebook, and offering AKC's list to
 * an ASCA exhibitor invites them to record a reason their registry does not have.
 */
const RESOLVING_NOTE = "Checking the show's rules…";
const UNAVAILABLE_NOTE = "Can't confirm the show's rules right now. Pull is still available";

/**
 * Pull's refund sentence is the same on every configured registry, so it does
 * not need the rulebook — which is what lets Pull stay available while the
 * lookup is in flight or has failed.
 */
const PULL_REFUND_FALLBACK = "Refunds for a pull are at the club's discretion.";

/**
 * MYK9-1976: the club's policy text is an online-only read (it does not replicate, and the
 * effective text needs the club's row too), so offline and uncached the chooser says so
 * rather than dropping the policy without a word.
 */
const POLICY_TEXT_UNAVAILABLE = {
  offline: 'The club’s refund policy can’t be shown offline. Withdraw and Pull work as described.',
  failed: 'The club’s refund policy can’t be shown right now. Withdraw and Pull work as described.',
};

/** Withdraw / Pull read as two clear choices: bold label, full-width, 44px+ target. */
const CHOICE_BUTTON_CLASS = 'w-full justify-start font-semibold';
/** "Keep my entry" on the chooser: secondary, unfilled, so it never reads as the main action. */
const KEEP_QUIET_CLASS = 'border-transparent bg-transparent text-muted-foreground hover:bg-muted';

/**
 * MYK9-3286: the dialog never grows past the visible screen. At 320×568 the chooser was 960px
 * tall with "Keep my entry" below the fold and no way to scroll to it. Bounded to the dynamic
 * viewport (so a phone's browser bars and a 150% text size still fit), and the popup itself
 * scrolls, so the wheel or a swipe anywhere in it reaches every choice and the club's policy.
 */
const CONTENT_FIT_CLASS = 'max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain pb-0';
/**
 * The footer stays pinned to the bottom of that scrolling popup, so the way out ("Keep my
 * entry") and the confirm button are always on screen. The popup has no bottom padding (the
 * footer carries it), so `bottom-0` is the popup's bottom edge in every engine, whether or not
 * it insets sticky positioning by the scroll container's padding. The side offsets reach the
 * popup's own padding, so scrolled content never shows beside the pinned footer.
 */
const FOOTER_PINNED_CLASS =
  'sticky bottom-0 -mx-6 border-t bg-background px-6 pb-6 pt-3 sm:rounded-b-lg';

export interface RemoveFromClassDialogProps {
  open: boolean;
  /**
   * MYK9-3286: the dog leaving the class. Two dogs entered in the same class on the same day
   * made every step read identically, so the exhibitor could not tell which entry was about to
   * be removed. Named on every step when given.
   */
  dogName?: string | null;
  /** The class row's `entries.id`. Identity for the chooser's state, not display. */
  classId: string | null;
  /** The class the exhibitor is leaving. */
  className: string | null;
  /**
   * The trial date / number that tells this class apart from a same-named one
   * in another trial (MYK9-631 round 1). Display only, appended after the class
   * name on every step. Optional: the secretary sheet has no such column.
   */
  classWhen?: string | null;
  /**
   * The show's rulebook, or the fact that we do not know it yet. Not a
   * RegistryId: "still looking" and "this is an AKC show" must not be the same
   * value (MYK9-632 round 4).
   */
  registry: ShowRegistryResolution;
  /**
   * MYK9-1976: the show, so the chooser can print the club's own refund and withdrawal
   * policy text under the two choices. Optional: without it (or offline, before the text
   * has loaded) the chooser shows its own two sentences only.
   */
  showId?: string | null;
  isSaving: boolean;
  /**
   * Why Withdraw cannot be offered for this row right now (a paid entry, a
   * checked-in dog). `null` when it can. Pull has its own.
   */
  withdrawDisabledReason?: string | null;
  pullDisabledReason?: string | null;
  /**
   * MYK9-2001: what she paid for this class, one sentence per line, said before she confirms
   * (`pullOutMoneyLines`). Empty or absent when nothing was paid. The caller builds it from the
   * entry's own recorded amounts; this dialog only shows it and promises no refund amount.
   */
  paidSummary?: readonly string[] | undefined;
  /**
   * Where focus goes when the dialog closes; the primitive's own restore (to
   * the trigger) when omitted. A caller whose trigger unmounts on success
   * supplies a surviving target (MYK9-658).
   */
  finalFocus?: (() => HTMLElement | boolean | null) | undefined;
  onOpenChange: (open: boolean) => void;
  onConfirm: (choice: { kind: RemoveFromClassKind; reason: WithdrawalReasonCode | null }) => void;
}

type Step = 'choose' | 'reason' | 'confirm';

export function RemoveFromClassDialog({
  open,
  onOpenChange,
  finalFocus,
  ...rest
}: RemoveFromClassDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent finalFocus={finalFocus ?? true} className={CONTENT_FIT_CLASS}>
        {/* Keyed on the class ID, and unmounted while closed, so the half-made
            choice can never be carried into a DIFFERENT class's dialog. The ID,
            not the name: two classes in one show can share a display name
            ("Container Novice A" in two trials), and a name-keyed chooser would
            hand the second one the first one's half-made choice. That is a
            remount, not a reset-in-an-effect (LESSONS: no setState in an effect
            body). */}
        {/* The key is the class ONLY, not the rulebook (MYK9-3286). Keying on the
            rulebook remounted the body when the registry lookup landed a moment after
            opening, which removed the focused button and dropped keyboard focus to the
            page underneath. A reason picked under one rulebook is still never carried
            into another: the body tags the pick with the rulebook it was offered by. */}
        <RemoveFromClassBody key={rest.classId ?? ''} {...rest} />
      </AlertDialogContent>
    </AlertDialog>
  );
}

type RemoveFromClassBodyProps = Omit<RemoveFromClassDialogProps, 'open' | 'onOpenChange'>;

function RemoveFromClassBody({
  dogName = null,
  className,
  classWhen = null,
  registry,
  showId = null,
  isSaving,
  withdrawDisabledReason = null,
  pullDisabledReason = null,
  paidSummary = [],
  onConfirm,
}: RemoveFromClassBodyProps) {
  // The class, named unambiguously. The body is keyed on `classId` precisely
  // because two classes in one show can share a display name; until round 1 the
  // COPY did not carry that distinction, so all three steps said the same
  // ambiguous string.
  const classLabel = (
    <>
      <strong>{className}</strong>
      {classWhen ? ` · ${classWhen}` : ''}
    </>
  );
  // MYK9-3286: the dog AND the class, so two dogs in one class on one day never read alike.
  const entryLabel = dogName ? (
    <>
      <strong>{dogName}</strong> in {classLabel}
    </>
  ) : (
    classLabel
  );
  const dogFrom = dogName ? (
    <>
      <strong>{dogName}</strong> from{' '}
    </>
  ) : null;
  const policy = registry.status === 'resolved' ? getWithdrawalPolicy(registry.registry) : null;
  const [step, setStep] = useState<Step>('choose');
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [kind, setKind] = useState<RemoveFromClassKind>('pull');
  // A reason is only meaningful under the registry it was offered by, so the pick is tagged with
  // that rulebook and reads as "no reason" once the lookup's answer changes (lands, fails, or
  // names another registry). Derived, not reset in an effect.
  const rulebookKey = registryResolutionKey(registry);
  const [picked, setPicked] = useState<{
    rulebookKey: string;
    code: WithdrawalReasonCode;
  } | null>(null);
  const reason = picked && picked.rulebookKey === rulebookKey ? picked.code : null;

  // Withdraw needs the rulebook; Pull never does. Its own eligibility refusal
  // still wins, because that one is about THIS entry rather than the show.
  const withdrawBlockedBecause =
    withdrawDisabledReason ??
    (registry.status === 'resolving'
      ? RESOLVING_NOTE
      : registry.status === 'unavailable'
        ? UNAVAILABLE_NOTE
        : null);

  const selectedReason = policy?.reasons.find(candidate => candidate.code === reason);
  // A withdrawal is never confirmable without a reason THIS registry offers.
  // Derived, not reset in an effect: if the answer changed under us the
  // exhibitor lands back on the reason list for the rulebook now in force,
  // rather than on a confirm step whose sentence has quietly lost its clause.
  // A withdrawal with no rulebook to read reasons from goes back to the chooser, where
  // Withdraw is closed until the rules are known; never a reason list with nothing in it.
  const effectiveStep: Step =
    kind === 'withdraw' && step !== 'choose' && !policy
      ? 'choose'
      : step === 'confirm' && kind === 'withdraw' && !selectedReason
        ? 'reason'
        : step;

  // MYK9-3286: moving between steps unmounts the button just pressed (Withdraw, Pull, a reason,
  // Back), which dropped focus to <body> so Tab walked the page underneath. Each step button
  // puts focus back on the dialog once the new step has rendered, if it left. Driven by the
  // press itself, never by an effect, so nothing here can move focus while the dialog closes.
  const goToStep = (next: Step) => {
    setStep(next);
    requestAnimationFrame(() => {
      const popup = titleRef.current?.closest<HTMLElement>('[role="alertdialog"]');
      if (!popup || !popup.isConnected || popup.contains(document.activeElement)) return;
      popup.focus({ preventScroll: true });
    });
  };

  const chooseWithdraw = () => {
    setKind('withdraw');
    setPicked(null);
    goToStep('reason');
  };

  const choosePull = () => {
    setKind('pull');
    setPicked(null);
    goToStep('confirm');
  };

  const pickReason = (code: WithdrawalReasonCode) => {
    setPicked({ rulebookKey, code });
    goToStep('confirm');
  };

  const confirm = () => {
    // Belt and braces: the action is disabled in this state, but a withdrawal
    // with no reason must never leave this component even if something else
    // manages to click it.
    if (kind === 'withdraw' && !selectedReason) return;
    onConfirm({ kind, reason: kind === 'withdraw' ? (selectedReason?.code ?? null) : null });
  };

  const title =
    effectiveStep === 'choose'
      ? dogName
        ? `Pull or withdraw ${dogName}?`
        : 'Pull or withdraw?'
      : effectiveStep === 'reason'
        ? dogName
          ? `Why are you withdrawing ${dogName}?`
          : 'Why are you withdrawing?'
        : kind === 'withdraw'
          ? dogName
            ? `Withdraw ${dogName} from this class?`
            : 'Withdraw from this class?'
          : dogName
            ? `Pull ${dogName} from this class?`
            : 'Pull from this class?';

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle ref={titleRef}>{title}</AlertDialogTitle>
        <AlertDialogDescription>
          {effectiveStep === 'choose' ? (
            <>{entryLabel}. Pick one. The club handles the fee differently for each.</>
          ) : effectiveStep === 'reason' ? (
            <>
              {entryLabel}. {policy?.registryId} recognises{' '}
              {policy?.reasons.length === 1 ? 'one reason' : 'these reasons'} for a withdrawal.
              Anything else is a pull.
            </>
          ) : kind === 'withdraw' ? (
            <>
              {/* `effectiveStep` guarantees a selected reason here, so the
                  sentence can never quietly lose its clause. */}
              You are withdrawing {dogFrom}
              {classLabel} because of: {selectedReason?.label}. Your withdrawal is recorded. The
              show secretary confirms the refund under the premium&apos;s rules.
            </>
          ) : (
            <>
              You are pulling {dogFrom}
              {classLabel}. {PULL_REFUND_FALLBACK}
            </>
          )}
        </AlertDialogDescription>
      </AlertDialogHeader>

      {effectiveStep !== 'reason' && paidSummary.length > 0 && (
        <div
          className="rounded-lg border bg-muted/40 p-3 text-sm"
          data-testid="pull-out-paid-summary"
        >
          <p className="font-medium">Payment for this class</p>
          {paidSummary.map(line => (
            <p key={line} className="mt-1 text-muted-foreground">
              {line}
            </p>
          ))}
        </div>
      )}

      {effectiveStep === 'choose' && (
        <div className="space-y-3">
          <div className="rounded-lg border p-3">
            <Button
              type="button"
              variant="outline"
              className={CHOICE_BUTTON_CLASS}
              disabled={Boolean(withdrawBlockedBecause)}
              onClick={chooseWithdraw}
            >
              Withdraw
            </Button>
            <p className="mt-2 text-sm text-muted-foreground">
              {policy
                ? `For ${policy.rulebookNamesReasons ? `a reason this show\u2019s registry recognises (${policy.reasons.map(entry => entry.label.toLowerCase()).join(' or ')})` : 'a judge change'}. ${policy.withdrawRefundNote}`
                : 'For a reason this show\u2019s registry recognises. Refund per the premium\u2019s rules; the show secretary confirms it.'}
            </p>
            {withdrawBlockedBecause && (
              <p className="mt-2 text-sm text-muted-foreground">{withdrawBlockedBecause}</p>
            )}
          </div>

          <div className="rounded-lg border p-3">
            <Button
              type="button"
              variant="outline"
              className={CHOICE_BUTTON_CLASS}
              disabled={Boolean(pullDisabledReason)}
              onClick={choosePull}
            >
              Pull
            </Button>
            <p className="mt-2 text-sm text-muted-foreground">
              The dog will not run, for any other reason. {PULL_REFUND_FALLBACK}
            </p>
            {pullDisabledReason && (
              <p className="mt-2 text-sm text-muted-foreground">{pullDisabledReason}</p>
            )}
          </div>

          <WithdrawalPolicyDisclosure
            showId={showId}
            heading="The club’s refund and withdrawal policy"
            // A nested scroll box only where there is room for one: on a phone the whole dialog
            // scrolls, and a box inside it trapped the wheel and hid the choices (MYK9-3286).
            className="rounded-lg border p-3 sm:max-h-48 sm:overflow-y-auto"
            // Never silent: offline and uncached, the chooser says why the text is missing.
            unavailable={POLICY_TEXT_UNAVAILABLE}
          />
        </div>
      )}

      {effectiveStep === 'reason' && policy && (
        <div className="space-y-3">
          {policy.reasons.map(entry => (
            <div key={entry.code} className="rounded-lg border p-3">
              <Button
                type="button"
                variant={reason === entry.code ? 'default' : 'outline'}
                className="w-full justify-start"
                onClick={() => pickReason(entry.code)}
              >
                {entry.label}
              </Button>
              {entry.documentationNote && (
                <p className="mt-2 text-sm text-muted-foreground">{entry.documentationNote}</p>
              )}
            </div>
          ))}
        </div>
      )}

      <AlertDialogFooter className={FOOTER_PINNED_CLASS}>
        {effectiveStep === 'choose' ? (
          // The way out is the quiet option: with only one footer button, the
          // filled outline style read as the main action (MYK9-988).
          <AlertDialogCancel disabled={isSaving} className={KEEP_QUIET_CLASS}>
            Keep my entry
          </AlertDialogCancel>
        ) : (
          <>
            <Button
              type="button"
              variant="ghost"
              disabled={isSaving}
              // Back from a CONFIRM belongs on the reason list only when there
              // is a reason list to go back to: a withdrawal, under a resolved
              // registry. A pull has no reason step, and while the registry is
              // resolving or unavailable `policy` is null — round 4's
              // `effectiveStep === 'reason' ? 'choose' : 'reason'` sent both of
              // those to a step that renders "undefined recognises these
              // reasons" with no buttons, which is a dead end, under a title
              // asking why you are withdrawing when you are not.
              onClick={() =>
                goToStep(
                  effectiveStep === 'confirm' && kind === 'withdraw' && policy ? 'reason' : 'choose'
                )
              }
            >
              Back
            </Button>
            <AlertDialogCancel disabled={isSaving}>Keep my entry</AlertDialogCancel>
          </>
        )}
        {effectiveStep === 'confirm' && (
          <AlertDialogAction
            onClick={confirm}
            disabled={isSaving || (kind === 'withdraw' && !selectedReason)}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {kind === 'withdraw' ? 'Withdrawing...' : 'Pulling...'}
              </>
            ) : kind === 'withdraw' ? (
              'Withdraw entry'
            ) : (
              'Pull entry'
            )}
          </AlertDialogAction>
        )}
      </AlertDialogFooter>
    </>
  );
}
