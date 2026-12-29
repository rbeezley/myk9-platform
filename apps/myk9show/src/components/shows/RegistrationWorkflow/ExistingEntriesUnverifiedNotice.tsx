import { Alert, AlertDescription } from '@/components/ui/alert';

/** MYK9-3726: the class list cannot be trusted to mark what the dog already holds. */
export function ExistingEntriesUnverifiedNotice({ unverified }: { unverified: boolean }) {
  if (!unverified) return null;
  return (
    <Alert data-testid="existing-entries-unverified">
      <AlertDescription>
        Could not check which classes these dogs are already entered in. Check the entry list before
        adding one.
      </AlertDescription>
    </Alert>
  );
}
