import React from 'react';
import { Link } from 'react-router-dom';
import { describeCodeProblem } from './SmartSignInPage.helpers';

interface CodeEntryFormProps {
  code: string;
  onCodeChange: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  canContinue: boolean;
  isLoading: boolean;
  error: string;
  /** The helper's previous code stopped working (MYK9-3703). */
  replaced: boolean;
  /** Offered to anyone without an account session. */
  showAccountLink: boolean;
  /** Where account sign-in returns to: the show they came from, when there is one. */
  accountReturnTo: string;
  onUseAccount: () => void;
}

/**
 * The code-only front door (MYK9-3704): what a last-minute helper with no
 * account sees. One box, one button, and no sign-in choices above it.
 */
export const CodeEntryForm: React.FC<CodeEntryFormProps> = ({
  code,
  onCodeChange,
  onSubmit,
  canContinue,
  isLoading,
  error,
  replaced,
  showAccountLink,
  accountReturnTo,
  onUseAccount,
}) => {
  const message = error || describeCodeProblem(code);

  return (
    <>
      {replaced ? (
        <div
          role="alert"
          className="mb-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-foreground"
        >
          <strong>Your code was replaced.</strong> Ask the secretary for the new one. Scores already
          on this phone are kept.
        </div>
      ) : (
        <p id="code-help" className="mb-3 text-center text-sm text-muted-foreground">
          Type the 5-character code from the secretary.
        </p>
      )}
      <form onSubmit={onSubmit}>
        <label className="sr-only" htmlFor="credential">
          Show passcode
        </label>
        <input
          type="text"
          id="credential"
          data-testid="credential-input"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="_ _ _ _ _"
          value={code}
          onChange={e => onCodeChange(e.target.value.replace(/\s/g, ''))}
          aria-invalid={!!message}
          aria-describedby={replaced ? 'credential-error' : 'code-help credential-error'}
          className="h-14 w-full rounded-md border border-input bg-background p-2 text-center font-mono text-2xl tracking-[0.3em] text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <div
          id="credential-error"
          aria-live="polite"
          className="my-2 min-h-5 text-center text-sm text-destructive"
        >
          {message}
        </div>
        <button
          type="submit"
          data-testid="continue-button"
          disabled={!canContinue || isLoading}
          aria-disabled={!canContinue || isLoading}
          className="h-11 w-full rounded-md bg-primary px-4 text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isLoading ? 'Checking…' : 'Continue'}
        </button>
      </form>
      {showAccountLink && (
        <p className="mt-1 text-center text-sm">
          <Link
            to={`/sign-in?returnTo=${encodeURIComponent(accountReturnTo)}`}
            onClick={onUseAccount}
            className="inline-flex min-h-11 items-center text-primary underline"
          >
            Sign in with your account instead
          </Link>
        </p>
      )}
    </>
  );
};
