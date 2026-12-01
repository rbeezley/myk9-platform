import { brandedEmail, brandedEmailButton } from '../_shared/brandedEmail.ts';

export type AuthEmailActionType = 'signup' | 'recovery' | 'magiclink' | 'reauthentication';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * `code` is the one-time code GoTrue sends alongside the link (`email_data.token`). A
 * magic-link email prints it so a signed-in person confirming a refund or role change can
 * type it into the open prompt instead of following the link (MYK9-1208).
 */
export function buildAuthEmailHtml(
  type: AuthEmailActionType,
  firstName: string,
  actionUrl: string,
  code?: string
): { subject: string; html: string } {
  const safeFirstName = escapeHtml(firstName);
  const safeActionUrl = escapeHtml(actionUrl);

  const layout = (title: string, body: string) => brandedEmail({ title, body });
  const button = (text: string) => brandedEmailButton(safeActionUrl, text);

  // MYK9-1208: "Secure password change" emails a code (no link) to confirm a password change.
  if (type === 'reauthentication') {
    const safeCode = code && /^\d{4,10}$/.test(code) ? code : '';
    return {
      subject: 'Your myK9Show confirmation code',
      html: layout(
        'Confirm it is you',
        `
        <p style="color: #1a1a1e; font-size: 16px;">Hi ${safeFirstName}, enter this code in myK9Show to finish changing your password.</p>
        <p style="color: #1a1a1e; font-size: 16px; text-align: center;"><strong style="font-size: 22px; letter-spacing: 4px;">${safeCode}</strong></p>
        <p style="color: #6b7280; font-size: 14px;">If you didn't ask to change your password, sign in and change it now, or contact the club.</p>
      `
      ),
    };
  }

  if (type === 'recovery') {
    return {
      subject: 'Reset your myK9Show password',
      html: layout(
        'Reset your password',
        `
        <p style="color: #1a1a1e; font-size: 16px;">Hi ${safeFirstName}, we received a request to reset your password. Click the button below to choose a new one.</p>
        ${button('Reset Password')}
        <p style="color: #6b7280; font-size: 14px;">If you didn't request this, you can safely ignore this email. The link expires in 24 hours.</p>
      `
      ),
    };
  }

  const isSignup = type === 'signup';
  const codeBlock =
    !isSignup && code && /^\d{4,10}$/.test(code)
      ? `<p style="color: #1a1a1e; font-size: 16px; text-align: center;">Or enter this code: <strong style="font-size: 22px; letter-spacing: 4px;">${code}</strong></p>`
      : '';
  return {
    subject: isSignup ? 'Confirm your myK9Show email' : 'Sign in to myK9Show',
    html: layout(
      isSignup ? 'Confirm your email' : 'Sign in to myK9Show',
      `<p style="color: #1a1a1e; font-size: 16px;">Hi ${safeFirstName}, ${
        isSignup
          ? 'thanks for signing up for myK9Show. Please confirm your email address to get started.'
          : 'click the button below to sign in.'
      }</p>
      ${button(isSignup ? 'Confirm Email' : 'Sign In')}
      ${codeBlock}
      <p style="color: #6b7280; font-size: 14px;">${
        isSignup
          ? "If you didn't create an account, you can safely ignore this email."
          : "If you didn't request this, you can safely ignore this email."
      }</p>`
    ),
  };
}
