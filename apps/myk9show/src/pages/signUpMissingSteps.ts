/** What is still missing before "Create account" works, in plain words ('' when nothing is). */
export function missingSignUpSteps(input: {
  agreedToTerms: boolean;
  firstName: string;
  lastName: string;
  email: string;
  passwordLength: number;
  minPasswordLength: number;
}): string[] {
  const missing: string[] = [];
  if (!input.agreedToTerms) missing.push('tick the agreement box at the top');
  if (!input.firstName.trim() || !input.lastName.trim())
    missing.push('enter your first and last name');
  if (!input.email.trim()) missing.push('enter your email address');
  if (input.passwordLength < input.minPasswordLength) {
    missing.push(`choose a password of at least ${input.minPasswordLength} characters`);
  }
  return missing;
}
