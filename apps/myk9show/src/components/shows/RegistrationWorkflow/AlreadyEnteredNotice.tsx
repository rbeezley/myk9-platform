/**
 * Explains the add-only class step's disabled "Already entered" checkboxes.
 *
 * `ClassSelectionStep` is SHARED between the exhibitor wizard and the
 * secretary/admin registration flow, so the recovery path must follow the
 * workflow mode: an exhibitor is pointed at the show team, while staff — who
 * ARE the show team — are pointed at Entry Management, the canonical surface
 * for changing or withdrawing an existing entry.
 *
 * @module RegistrationWorkflow/AlreadyEnteredNotice
 */

import React from 'react';
import { Link } from 'react-router-dom';
import type { WorkflowMode } from './RegistrationWorkflow.types';

interface AlreadyEnteredNoticeProps {
  showId: string;
  dogName: string;
  /** Defaults to the exhibitor wizard, the only caller that omits it. */
  workflowMode?: WorkflowMode | undefined;
}

// INTENT: this wizard is add-only — classes a dog already entered render
// disabled with no withdraw/move-up path. Say so plainly once (per dog, not
// per row) and point at the surface that owns changing an entry, instead of
// leaving the disabled checkboxes unexplained. That was the show team's message
// thread until MYK9-1963 (owner, 2026-11-13): My Shows lets her pull or
// withdraw an entry herself, but it has no class-change or move-up action, and
// withdrawing blocks online re-entry into the same class. So My Shows is the
// answer for seeing/pulling, and a class change still goes to the secretary at
// /messages/:showId, in a new tab so the wizard keeps its selections and step
// (Codex P2 on PR #3891); the wizard only adds
// (exhibitor-elderly-novice audit 2026-07-23, row 11; docs/INTENT.md
// "I trust this with my day"). Staff never see that line — telling a
// secretary to message the show team opens a thread with themselves; they get
// the existing Entry Management deep link instead.
export const AlreadyEnteredNotice: React.FC<AlreadyEnteredNoticeProps> = ({
  showId,
  dogName,
  workflowMode = 'exhibitor',
}) => {
  const isStaff = workflowMode !== 'exhibitor';

  return (
    // MYK9-3296: one line, with the way to change the entry on demand.
    <div className="mb-2 text-sm">
      <p>{dogName} is already entered in this show.</p>
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center font-medium text-primary underline underline-offset-4">
          Manage existing entry
        </summary>
        <div className="rounded-md border border-border bg-muted/30 p-3">
          Classes marked &ldquo;Already entered&rdquo; can&apos;t be changed here.{' '}
          {isStaff ? (
            <>
              To change or withdraw an existing entry, use{' '}
              <Link
                to={`/shows/${showId}/entries`}
                className="font-medium underline underline-offset-2"
                target="_blank"
                rel="noopener noreferrer"
              >
                Entry Forms
              </Link>
              .
            </>
          ) : (
            <>
              To see or pull this entry, open it in{' '}
              <Link
                to="/exhibitor/entries"
                className="font-medium underline underline-offset-2"
                target="_blank"
                rel="noopener noreferrer"
              >
                My Shows
              </Link>
              . To change a class,{' '}
              <Link
                to={`/messages/${showId}`}
                className="font-medium underline underline-offset-2"
                target="_blank"
                rel="noopener noreferrer"
              >
                message the secretary
              </Link>
              .
            </>
          )}
        </div>
      </details>
    </div>
  );
};
