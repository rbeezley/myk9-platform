/**
 * States a person's record can be in that the reader must know about before
 * they trust anything else on the page.
 *
 * Until MYK9-153 a removed person had no record page at all — `/people/:id`
 * bounced — so "removed" was a state the app could only express by hiding
 * things. A record you can read but not act on has to say why.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Merge, RotateCcw, UserX } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export interface PersonLifecycleBannerProps {
  /** ISO timestamp; presence means the person is soft-deleted. */
  deletedAt?: string | undefined;
  status?: 'active' | 'suspended' | string | undefined;
  /** Set when a merge retired this record and is not undone: the page names the kept person. */
  mergedInto?: { keptPersonId: string; keptName: string; mergedAt: string } | null | undefined;
  /** Omitted unless the viewer may undo the merge (site admins). */
  onUndoMerge?: (() => void) | undefined;
  /** True while the merge lookup runs, so a merged record never flashes "removed". */
  mergeChecking?: boolean | undefined;
  /** Omitted when the viewer may not restore — the banner still explains. */
  onRestore?: (() => void) | undefined;
  isRestoring?: boolean;
}

/** "on 30 July 2026", or nothing at all if the timestamp is unusable. */
function formatWhen(iso: string | undefined): string {
  if (!iso) return '';
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return '';
  return ` on ${when.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })}`;
}

export const PersonLifecycleBanner: React.FC<PersonLifecycleBannerProps> = ({
  deletedAt,
  status,
  mergedInto,
  onUndoMerge,
  mergeChecking = false,
  onRestore,
  isRestoring = false,
}) => {
  // A merged-away record is soft-deleted too, but "removed" is the wrong word: nothing was
  // thrown away, the kept record holds everything, and Undo merge is the way back (MYK9-3050).
  if (deletedAt && mergeChecking) return null;
  if (deletedAt && mergedInto) {
    return (
      <Alert role="status">
        <Merge className="h-4 w-4" />
        <AlertTitle>
          Merged into {mergedInto.keptName}
          {formatWhen(mergedInto.mergedAt)}
        </AlertTitle>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>
            This record is hidden from every list. Their dogs, entries and history now sit on the
            kept record.
          </span>
          <Link
            to={`/people/${mergedInto.keptPersonId}`}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Open {mergedInto.keptName}
          </Link>
          {onUndoMerge && (
            <Button variant="outline" onClick={onUndoMerge} className="gap-2">
              <RotateCcw className="h-4 w-4" />
              Undo merge
            </Button>
          )}
        </AlertDescription>
      </Alert>
    );
  }

  // Removed outranks suspended: a removed person is also, technically, still
  // whatever status they held, and stacking two banners buries the one that
  // matters.
  if (deletedAt) {
    return (
      <Alert variant="destructive" role="status">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>This person was removed{formatWhen(deletedAt)}</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>
            They are hidden from every list and cannot be edited. Restoring brings back the person,
            but their roles stay disabled until an admin assigns access again.
          </span>
          <Link
            to="/admin/permissions?tab=assignments"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Manage roles
          </Link>
          {onRestore && (
            <Button variant="outline" onClick={onRestore} disabled={isRestoring} className="gap-2">
              <RotateCcw className="h-4 w-4" />
              {isRestoring ? 'Restoring...' : 'Restore person'}
            </Button>
          )}
        </AlertDescription>
      </Alert>
    );
  }

  if (status === 'suspended') {
    return (
      <Alert role="status">
        <UserX className="h-4 w-4" />
        <AlertTitle>This account is suspended</AlertTitle>
        <AlertDescription>
          They cannot sign in. Their entries, dogs and history are unaffected.
        </AlertDescription>
      </Alert>
    );
  }

  return null;
};

export default PersonLifecycleBanner;
