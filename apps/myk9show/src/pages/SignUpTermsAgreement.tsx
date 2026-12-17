import React from 'react';
import { Link } from 'react-router-dom';

interface SignUpTermsAgreementProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/**
 * The agreement comes first on the sign-up page because it unlocks every way to sign up,
 * including Google and Apple. It sits above them so nobody scrolls past a form to find it.
 */
export const SignUpTermsAgreement: React.FC<SignUpTermsAgreementProps> = ({
  checked,
  onChange,
}) => (
  <div className="mb-4 rounded-lg border border-input bg-muted/40 p-3">
    <p className="mb-2 font-medium">Check this box first, then choose how to sign up</p>
    <div className="flex items-start gap-3">
      <input
        type="checkbox"
        id="agreedToTerms"
        checked={checked}
        onChange={e => onChange(e.target.checked)}
        className="mt-0.5 h-6 w-6 shrink-0 rounded border-input text-primary focus:ring-ring"
      />
      <label htmlFor="agreedToTerms" className="min-h-11 flex-1 py-2 text-foreground">
        I agree to the{' '}
        <Link to="/terms" className="text-primary underline">
          Terms of Service
        </Link>{' '}
        and{' '}
        <Link to="/privacy" className="text-primary underline">
          Privacy Policy
        </Link>
      </label>
    </div>
  </div>
);
