import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { EntryRowActionMenu } from './EntryRowActionMenu';
import type { HandlerClashLandingClass } from './handlerClashLanding';

/** The DOM id of a dog's "Open entry form" button, so Back to list can return focus to it. */
export function clashOpenFormButtonId(entryId: string): string {
  return `handler-clash-open-${entryId}`;
}

interface HandlerClashLandingProps {
  classes: HandlerClashLandingClass[];
  /** The entry form each dog is on, so "Open entry form" can focus it. */
  groupKeyByEntryId: ReadonlyMap<string, string>;
  focusedKey: string | null;
  onOpenForm: (groupKey: string, entryId: string) => void;
  onOpenEditEntry: ((entry: EntryManagementEntry) => void) | undefined;
  /** Records that this exact group of dogs shares a handler on purpose (MYK9-2704). */
  onConfirmShared: (signature: string) => Promise<unknown>;
  confirming: boolean;
  /** No connection: confirming is online-only, so the button waits and says why. */
  offline: boolean;
  confirmError: string | null;
  /** The signature whose save failed; the error shows under that group only. */
  confirmErrorSignature: string | null;
}

/**
 * MYK9-2704: the dogs the Finish list's handler line counted, by class and then handler. The
 * existing Change handler action is on each row; the form-wide actions stay on the entry form,
 * one press away, scoped to that dog's own registration.
 */
export function HandlerClashLanding({
  classes,
  groupKeyByEntryId,
  focusedKey,
  onOpenForm,
  onOpenEditEntry,
  onConfirmShared,
  confirming,
  offline,
  confirmError,
  confirmErrorSignature,
}: HandlerClashLandingProps) {
  if (classes.length === 0) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        None of the dogs this link named are on the list any more.
      </p>
    );
  }
  return (
    <div className="space-y-4" data-testid="handler-clash-landing">
      {classes.map(cls => (
        <section key={cls.classKey} aria-label={cls.classLabel} className="space-y-2">
          <h3 className="text-sm font-semibold">{cls.classLabel}</h3>
          {cls.handlers.map(handler => (
            <div key={handler.handlerKey} className="rounded-lg border p-3">
              <h4 className="mb-2 text-sm text-muted-foreground">
                Handler: <span className="font-medium text-foreground">{handler.handlerName}</span>
              </h4>
              {handler.confirmed && (
                <p className="mb-2 text-sm text-muted-foreground">
                  Confirmed: these dogs share this handler. They are off the Finish list.
                </p>
              )}
              {handler.updatedGroupHref && !handler.confirmed && (
                <p className="mb-2 text-sm text-muted-foreground">
                  This handler now has other dogs too.{' '}
                  <Link to={handler.updatedGroupHref} className="font-medium underline">
                    See the updated group
                  </Link>
                </p>
              )}
              {handler.signature && !handler.confirmed && (
                <div className="mb-2 space-y-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    disabled={confirming || offline}
                    onClick={() => {
                      void onConfirmShared(handler.signature as string).catch(() => undefined);
                    }}
                  >
                    These dogs share a handler
                  </Button>
                  {offline && (
                    <p role="status" className="text-sm text-muted-foreground">
                      You are offline. Connect to the internet to confirm this.
                    </p>
                  )}
                  {confirmError && confirmErrorSignature === handler.signature && (
                    <p role="alert" className="text-sm text-destructive">
                      Could not save that: {confirmError}
                    </p>
                  )}
                </div>
              )}
              <ul className="divide-y">
                {handler.entries.map(({ entry, sharesHandler }) => {
                  const groupKey = groupKeyByEntryId.get(entry.id);
                  return (
                    <li key={entry.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="flex items-center gap-2">
                        <span className="font-semibold">{entry.dogName}</span>
                        {sharesHandler && (
                          <span className="text-xs font-medium text-primary">Same handler</span>
                        )}
                      </span>
                      <span className="flex items-center gap-1">
                        {groupKey && (
                          <Button
                            type="button"
                            variant={groupKey === focusedKey ? 'secondary' : 'outline'}
                            size="sm"
                            className="min-h-11"
                            aria-label={`Open entry form for ${entry.dogName}`}
                            id={clashOpenFormButtonId(entry.id)}
                            onClick={() => onOpenForm(groupKey, entry.id)}
                          >
                            Open entry form
                          </Button>
                        )}
                        <EntryRowActionMenu entry={entry} onOpenEditEntry={onOpenEditEntry} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
