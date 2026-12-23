import { cn } from '@/lib/utils';
import {
  DIRECTORY_WAITS_FOR_APPROVAL_TEXT,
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
