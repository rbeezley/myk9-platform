import { friendlyAuthError } from '@/lib/authErrorCopy';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useShowQuery } from '@/hooks/queries/useShowsDatabase';
import {
  buildSignUpPathForRedirect,
  getShowEntryRedirectShowId,
  getSignInReturnTo,
  isSignedIn,
  persistSignInRedirect,
} from './SignInPage.helpers';
import {
  classifyCredential,
  normalizeCredential,
  resolveLiveHint,
  resolveSignInHeading,
  type PendingPasscode,
  EMPTY_PASSWORD_COPY,
  INVALID_COPY,
} from './SmartSignInPage.helpers';
import { AlreadySignedInCard } from './AlreadySignedInCard';
import { SignInCredentialForm } from './SignInCredentialForm';
import { PasscodeDetailsForm } from './PasscodeDetailsForm';
import { CodeEntryForm } from './CodeEntryForm';
import { clearPasscodeReplaced, readPasscodeReplaced } from './passcodeReplaced';
import { LockedCredentialChip } from './LockedCredentialChip';
import { SocialSignInButtons } from './SocialSignInButtons';
import { PasscodeJoinDialog } from './PasscodeJoinDialog';
import { accountCanWorkShow } from './accountCanWorkShow';
import { clearHandedOffPasscode, readHandedOffPasscode } from './passcodeHandoff';
import { validatePasscode } from './validatePasscode';
import { useScannedCode } from './useScannedCode';
import { SignInCardHeader } from './SignInCardHeader';
import { ScannedJudgeNote } from './ScannedJudgeNote';
import { startAnonymousRingsideSession } from './ringsideAnonSession';
import { adoptHeldRingsideScoresForLiveClaim } from '@/services/replication/heldRingsideScores';
import { useRingsideGrantStore } from '@/store/ringsideGrantStore';
import type { TurnstileChallengeHandle } from '@/components/security/TurnstileChallenge';
import { getTurnstileSiteKey } from '@/config/turnstile';
import { isAddYourClubTarget } from '@/components/landing/lifecycle/landingCtas';

/**
 * SmartSignInPage — the single email-or-passcode front door (Phase 1b),
 * with email and password on one screen (MYK9-853).
 *
 * One field disambiguates client-side (see `classifyCredential`): an email
 * keeps the password field beside it (reusing `PasswordSubForm`) in the same
 * `<form>`, so a browser password manager can fill both and one submit signs
 * in. A valid passcode hides the password field and, once committed, is
 * validated server-side, then — for a signed-in account — routed through the
 * §2.2 confirmation that attaches a show-scoped ringside grant (Phase 1c).
 * Anonymous passcodes route straight to `/at-show/:showId`.
 *
 * INTENT: respects the clock (≤2 taps — one submit for email+password),
 * plain language, no jargon, visible labels, `aria-live` on every
 * transition. The signed-in confirmation is the only added prompt for the
 * rare signed-in-types-passcode case. Anonymous passcode users get one
 * OPTIONAL "Your name" field (never required, never an extra tap) so they
 * show a real name in show presence instead of "Judge".
 */
interface SmartSignInPageProps {
  passcodeOnly?: boolean;
}

const SmartSignInPage: React.FC<SmartSignInPageProps> = ({ passcodeOnly = false }) => {
  const [searchParams] = useSearchParams();
  const [handedOff] = useState(readHandedOffPasscode);
  const [replaced, setReplaced] = useState(readPasscodeReplaced);
  const [credential, setCredential] = useState(() => handedOff ?? searchParams.get('code') ?? '');
  const [displayName, setDisplayName] = useState('');
  const [step, setStep] = useState<'input' | 'passcode'>(handedOff ? 'passcode' : 'input');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [pending, setPending] = useState<PendingPasscode | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileChallengeHandle>(null);
  const submissionPendingRef = useRef(false);

  const navigate = useNavigate();
  const {
    user,
    firstName,
    signIn,
    signInWithGoogle,
    signInWithApple,
    loading: authLoading,
    userWithRoles,
    hasRole,
    personIdentityState,
  } = useAuthContext();
  const setGrant = useRingsideGrantStore(state => state.setGrant);

  // Used once: a later visit starts with an empty field.
  useEffect(() => clearHandedOffPasscode(), []);

  const isLoading = loading || authLoading;
  const kind = useMemo(() => classifyCredential(credential), [credential]);
  const turnstileSiteKey = getTurnstileSiteKey();
  const captchaRequired = turnstileSiteKey.length > 0;
  // Supabase verifies CAPTCHA when it creates an anonymous Auth user. A reused
  // anonymous session was already admitted through that boundary, so it can be
  // refreshed/re-stamped without consuming an unverified second token.
  const anonymousPasscodeNeedsCaptcha = captchaRequired && kind === 'passcode' && !user;
  const hasAccount = Boolean(user) && user?.is_anonymous !== true;
  // MYK9-3705: a scanned or carried code opens on the name step, but an account must not: that
  // step joins anonymously, which would replace their session.
  const onNameStep = step === 'passcode' && !hasAccount;
  const scanned = useScannedCode(handedOff);
  const forScannedCode = onNameStep && credential === handedOff;
  const judge = forScannedCode ? scanned.judge : null;
  const lookingUp = forScannedCode && scanned.pending;
  const signInReturnTo = useMemo(() => getSignInReturnTo(searchParams), [searchParams]);
  // A replaced code lands on /sign-in (the ringside gate's redirect); show code entry there.
  const replacedAtRingside = replaced && !hasAccount && signInReturnTo.startsWith('/at-show');
  const codeOnly = passcodeOnly || replacedAtRingside;
  const validCredential = codeOnly ? kind === 'passcode' : kind === 'email' || kind === 'passcode';
  // The first step commits a branch, not its requirements (the passcode step owns the CAPTCHA).
  const canContinue = validCredential;
  const signUpPath = useMemo(
    () =>
      searchParams.has('redirectTo') || searchParams.has('returnTo')
        ? buildSignUpPathForRedirect(signInReturnTo)
        : '/sign-up',
    [searchParams, signInReturnTo]
  );
  const entryShowId = useMemo(() => getShowEntryRedirectShowId(signInReturnTo), [signInReturnTo]);
  const { data: entryShow } = useShowQuery(entryShowId ?? '');
  const heading = resolveSignInHeading({
    addYourClub: isAddYourClubTarget(signInReturnTo),
    kind,
    step: onNameStep ? 'passcode' : 'input',
    passcodeOnly: codeOnly,
    hasAccount,
    replaced,
    ...(entryShowId && entryShow?.name ? { entryShowName: entryShow.name } : {}),
  });

  // Once committed, the password field hides and a bare Continue button takes over.
  const showPasswordSection = kind !== 'passcode';
  const showContinueButton = kind === 'passcode';
  // A password-field error (wrong password, blank password) belongs beside
  // the field it's about; anything else (invalid shape, a rejected passcode
  // before the branch commits) belongs beside the credential field.
  const errorBelongsToPassword = kind === 'email';

  const liveHint = resolveLiveHint(kind);
  const describedBy = [
    'credential-hint',
    'credential-help',
    !errorBelongsToPassword && error ? 'credential-error' : null,
  ]
    .filter(Boolean)
    .join(' ');

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      persistSignInRedirect(signInReturnTo);
      await signInWithGoogle(signInReturnTo);
    } catch (err: unknown) {
      setError(friendlyAuthError(err, 'google'));
      setGoogleLoading(false);
    }
  };

  const handleAppleSignIn = async () => {
    setError('');
    setAppleLoading(true);
    try {
      persistSignInRedirect(signInReturnTo);
      await signInWithApple(signInReturnTo);
    } catch (err: unknown) {
      setError(friendlyAuthError(err, 'apple'));
      setAppleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // A disabled button doesn't block Enter from the text input — guard against
    // a double-submit firing validatePasscode/signIn twice (burns a rate-limit
    // attempt). Also wait out `authLoading`: until auth restore resolves,
    // `user` is null even for a returning account, which would misroute a
    // passcode into the account-less anon-session branch and clobber the real
    // session.
    if (isLoading || submissionPendingRef.current || !canContinue) return;
    setError('');

    if (kind === 'passcode') {
      // Account-less passcode: commit to the branch, then collect the optional
      // name and the security check on the step that owns them. Neither may
      // sit beside the smart input, where five typed characters are still
      // ambiguous between a passcode and the start of an email — see
      // PasscodeDetailsForm.
      if (!user || user.is_anonymous === true) {
        turnstileRef.current?.reset();
        setCaptchaToken(null);
        setStep('passcode');
        return;
      }

      setLoading(true);
      submissionPendingRef.current = true;
      try {
        // Signed-in account: validate only (no anon session — Locked Decision
        // #8 keeps the account session untouched), then confirm before
        // expanding role (Phase 1c §2.2). DB access stays auth.uid()-based.
        const normalizedCredential = normalizeCredential(credential);
        const result = await validatePasscode(normalizedCredential);
        if (!result.ok) {
          setError(result.message);
          return;
        }
        setPending({
          showId: result.showId,
          showName: result.showName,
          role: result.role,
          passcode: normalizedCredential,
          ...(result.judgeName ? { judgeName: result.judgeName } : {}),
          // An exhibitor code is not a staff code; it keeps the ordinary confirmation.
          needsSignOut:
            result.role !== 'exhibitor' &&
            !(await accountCanWorkShow(result.showId, userWithRoles, hasRole, personIdentityState)),
        });
      } finally {
        submissionPendingRef.current = false;
        setLoading(false);
      }
      return;
    }

    if (kind !== 'email') {
      // Defensive: `canContinue` already guarantees `kind` is 'email' or
      // 'passcode' here ('passcode' returned above), so this only narrows the
      // type — it is not reachable through the disabled/hidden controls.
      setError(INVALID_COPY);
      return;
    }

    if (password === '') {
      setError(EMPTY_PASSWORD_COPY);
      document.getElementById('password')?.focus();
      return;
    }
    if (captchaRequired && !captchaToken) return;

    submissionPendingRef.current = true;
    setLoading(true);
    try {
      await signIn(
        normalizeCredential(credential),
        password,
        captchaRequired ? (captchaToken ?? undefined) : undefined
      );
      navigate(signInReturnTo);
    } catch (err: unknown) {
      setError(friendlyAuthError(err, 'signIn'));
    } finally {
      if (captchaRequired) turnstileRef.current?.reset();
      submissionPendingRef.current = false;
      setLoading(false);
    }
  };

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Enter from the name field gets past a disabled button.
    if (isLoading || lookingUp || submissionPendingRef.current) return;
    if (anonymousPasscodeNeedsCaptcha && !captchaToken) return;
    setError('');
    setLoading(true);
    submissionPendingRef.current = true;
    try {
      const normalizedCredential = normalizeCredential(credential);
      // Account-less: mint an anonymous session stamped with the ringside
      // claim (Phase C/D) so the DB admits this device's offline reads/writes,
      // then keep the UI role + presence identity in the client grant.
      let result;
      try {
        result =
          captchaRequired && !user
            ? await startAnonymousRingsideSession(normalizedCredential, {
                ...(captchaToken ? { captchaToken } : {}),
                requireCaptcha: true,
              })
            : await startAnonymousRingsideSession(normalizedCredential);
      } finally {
        if (captchaRequired) turnstileRef.current?.reset();
      }
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const typedName = displayName.trim();
      // `setGrant` itself persists the confirmed claim to the offline-reload
      // fallback cache (ringsideGrantStore.ts) — the single choke point every
      // successful passcode entry passes through, this call included (MYK9-834).
      setGrant({
        showId: result.showId,
        role: result.role,
        passcode: normalizedCredential,
        ...(typedName ? { name: typedName } : {}),
        sessionId: crypto.randomUUID(),
        source: 'passcode',
      });
      // Scores an earlier passcode session left queued for this show now upload
      // under this claim (MYK9-1205). Not awaited: it never delays the ring.
      void adoptHeldRingsideScoresForLiveClaim();
      clearPasscodeReplaced();
      navigate(`/at-show/${result.showId}`);
    } finally {
      submissionPendingRef.current = false;
      setLoading(false);
    }
  };

  const handleConfirmJoin = () => {
    if (!pending) return;
    setIsJoining(true);
    setGrant({
      showId: pending.showId,
      role: pending.role,
      ...(user?.id ? { authUserId: user.id } : {}),
      passcode: pending.passcode,
      source: 'passcode',
    });
    clearPasscodeReplaced();
    navigate(`/at-show/${pending.showId}`);
  };

  const changeCredential = (value: string) => {
    setCredential(value);
    if (error) setError('');
  };

  const chooseAccountSignIn = () => {
    clearPasscodeReplaced();
    setReplaced(false);
  };

  const editCredential = () => {
    turnstileRef.current?.reset();
    setCaptchaToken(null);
    setStep('input');
    setPassword('');
    setError('');
  };

  // MYK9-1280: a signed-in account at /sign-in gets a card, not a credential form. The at-show
  // passcode entry (passcodeOnly) is how a signed-in account joins a show, so it keeps its form.
  if (!passcodeOnly && isSignedIn(user, authLoading)) return <AlreadySignedInCard />;

  // Two different insets, because the fixed chrome is not one thing.
  //
  // The HEADER is `fixed`, so it never pushes this page down: subtracting its
  // height from min-height leaves the centring region starting at y=0, and on a
  // short viewport the card centres UNDER the header (measured -8px at 653px).
  // Pad the top by the HEADER height so the region starts below it.
  //
  // The PWA install BANNER is different — it renders an in-flow spacer that has
  // already pushed this page down, and it moves the header down with it. So the
  // height to subtract is the BANNER's, not the combined --app-top-inset:
  // subtracting the combined value double-counts the header, and using
  // 100vh flat overflows by the banner's height whenever it shows.
  return (
    <div className="flex min-h-[calc(100vh-var(--pwa-banner-height,0px))] flex-col items-center justify-center bg-background px-3 pb-2 pt-[var(--app-header-height,3rem)]">
      <div className="bg-card p-6 rounded-2xl shadow-xl w-full max-w-md">
        <SignInCardHeader
          heading={judge ? `You’re scoring for Judge ${judge.name}` : heading}
          {...(judge ? { showName: judge.showName } : {})}
        />
        {!codeOnly && (
          <div className="text-muted-foreground mb-2 text-center text-sm">
            Don't have an account?{' '}
            <Link to={signUpPath} className="text-primary hover:underline font-medium">
              Create account
            </Link>
          </div>
        )}

        {/* aria-live region announcing branch + step transitions. */}
        <div className="sr-only" aria-live="polite">
          {onNameStep
            ? 'Show passcode entered. Add your name if you like, then continue.'
            : liveHint}
        </div>

        {onNameStep ? (
          // A join already sent cannot be called back, so nothing on this step changes under it.
          <fieldset disabled={loading} className="min-w-0">
            {!judge && (
              <LockedCredentialChip
                value={normalizeCredential(credential)}
                onEdit={editCredential}
              />
            )}
            <PasscodeDetailsForm
              displayName={displayName}
              onDisplayNameChange={setDisplayName}
              onSubmit={handlePasscodeSubmit}
              isLoading={isLoading}
              error={error || (forScannedCode ? scanned.problem : '')}
              submitLabel={judge ? 'Start' : lookingUp ? 'Checking…' : 'Continue'}
              needsCaptcha={anonymousPasscodeNeedsCaptcha}
              turnstileSiteKey={turnstileSiteKey}
              turnstileRef={turnstileRef}
              onTokenChange={setCaptchaToken}
              submitDisabled={lookingUp || (anonymousPasscodeNeedsCaptcha && !captchaToken)}
            />
            {judge && (
              <ScannedJudgeNote
                name={judge.name}
                onChangeCode={() => {
                  setCredential('');
                  editCredential();
                }}
              />
            )}
          </fieldset>
        ) : codeOnly ? (
          <CodeEntryForm
            code={credential}
            onCodeChange={changeCredential}
            onSubmit={handleSubmit}
            canContinue={canContinue}
            isLoading={isLoading}
            error={error}
            replaced={replaced}
            showAccountLink={!hasAccount}
            accountReturnTo={signInReturnTo === '/' ? '/at-show' : signInReturnTo}
            onUseAccount={chooseAccountSignIn}
          />
        ) : (
          <>
            <SocialSignInButtons
              onGoogle={handleGoogleSignIn}
              onApple={handleAppleSignIn}
              disabled={isLoading || googleLoading || appleLoading}
            />
            <div className="relative my-2">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-input" />
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="bg-card px-2 text-muted-foreground">or</span>
              </div>
            </div>

            <SignInCredentialForm
              credential={credential}
              onCredentialChange={changeCredential}
              kind={kind}
              liveHint={liveHint}
              describedBy={describedBy}
              error={error}
              errorBelongsToPassword={errorBelongsToPassword}
              onSubmit={handleSubmit}
              canContinue={canContinue}
              isLoading={isLoading}
              showPasswordSection={showPasswordSection}
              showContinueButton={showContinueButton}
              password={password}
              onPasswordChange={setPassword}
              showPassword={showPassword}
              onToggleShowPassword={() => setShowPassword(prev => !prev)}
              captchaRequired={captchaRequired}
              captchaToken={captchaToken}
              turnstileSiteKey={turnstileSiteKey}
              turnstileRef={turnstileRef}
              onTokenChange={setCaptchaToken}
            />
          </>
        )}
      </div>

      {pending && (
        <PasscodeJoinDialog
          userName={firstName ?? user?.email ?? 'you'}
          showName={pending.showName}
          role={pending.role}
          passcode={pending.passcode}
          judgeName={pending.judgeName}
          needsSignOut={pending.needsSignOut}
          isJoining={isJoining}
          onConfirm={handleConfirmJoin}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
};

export default SmartSignInPage;
