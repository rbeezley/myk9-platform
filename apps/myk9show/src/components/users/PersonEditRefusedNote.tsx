import { cn } from '@/lib/utils';

export const PERSON_HAS_SIGN_IN_TEXT =
  'This person has their own myK9 sign-in, so only they or a myK9 administrator can change their name, phone and address.';
export const PERSON_NOT_YOURS_TEXT =
  'Only staff who added them, staff of a show that added them or includes their dog, or a myK9 administrator can change these details.';

/** Why Edit is not offered, shown where the button would be (MYK9-3437). */
export function PersonEditRefusedNote({
  hasSignIn,
  className,
}: {
  hasSignIn: boolean;
  className?: string;
}) {
  return (
    <p data-testid="person-edit-refused" className={cn('text-sm text-muted-foreground', className)}>
      {hasSignIn ? PERSON_HAS_SIGN_IN_TEXT : PERSON_NOT_YOURS_TEXT}
    </p>
  );
}
