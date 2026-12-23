import { cn } from '@/lib/utils';

export const PERSON_HAS_SIGN_IN_TEXT =
  'This person has their own myK9 sign-in, so only they can change their name, phone and address.';
export const PERSON_NOT_YOURS_TEXT =
  'Only the person who added them, or staff of a show that added them or includes their dog, can change these details.';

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
