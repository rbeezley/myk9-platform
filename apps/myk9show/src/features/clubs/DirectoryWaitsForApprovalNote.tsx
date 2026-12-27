import { cn } from '@/lib/utils';
import {
  DIRECTORY_WAITS_FOR_APPROVAL_TEXT,
  JUDGES_WAIT_FOR_APPROVAL_TEXT,
  useDirectoryWaitsForApproval,
} from './directoryWaitsForApproval';

/** One line under a directory search, shown only while the club waits for approval. */
export function DirectoryWaitsForApprovalNote({ className }: { className?: string }) {
  const waits = useDirectoryWaitsForApproval();
  if (!waits) return null;
  return (
    <p
      data-testid="directory-waits-for-approval"
      className={cn('text-sm text-muted-foreground', className)}
    >
      {DIRECTORY_WAITS_FOR_APPROVAL_TEXT}
    </p>
  );
}

/** Where "Add a new judge" would be, while the club waits for approval. */
export function JudgesWaitForApprovalNote({ className }: { className?: string }) {
  const waits = useDirectoryWaitsForApproval();
  if (!waits) return null;
  return (
    <p className={cn('text-sm text-muted-foreground', className)}>
      {JUDGES_WAIT_FOR_APPROVAL_TEXT}
    </p>
  );
}
