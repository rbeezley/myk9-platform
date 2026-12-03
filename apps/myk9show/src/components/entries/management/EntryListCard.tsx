import React, { useState } from 'react';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DeleteObjectDialog, entryDeleteDetail } from '@/features/delete';
import { CheckInStatusIndicator } from '@/components/common/CheckInStatusIndicator';
import { getStatusDescriptor } from '@/components/status';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Users,
  Hash,
  MessageSquare,
  Gift,
  ChevronDown,
  PencilLine,
  Trash2,
  CreditCard,
} from 'lucide-react';
import { EntryStatus } from '@/types/show-registration-types';
import { RowActionMenu } from '@/components/ui/RowActionMenu';
import { isCompable } from './compEligibility';
import {
  getEffectivePaymentStatus,
  getEntryStatusBadge,
  getPaymentStatusBadge,
} from '@/utils/entryManagementUtils';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { EmailStatusIcon } from '@/components/entries/EmailStatusIcon';
import { CHECKIN_STATUSES } from '@myk9/core';
import { WithdrawalReasonDialog, type WithdrawalReasonChoice } from './WithdrawalReasonDialog';
import { removalSummaryLine } from './removalSummaryLine';
import { RefundEntryDialog } from './RefundEntryDialog';
import { isStripeRefundable } from './refundEligibility';
import { RequestPaymentDialog } from './RequestPaymentDialog';
import { isPaymentRequestable } from './paymentRequestEligibility';
import { EntryDecisionEmailStatusBadge } from '@/features/lifecycle-emails';
import type { EntryListCardProps } from './EntryListCard.types';
import { EntryStatusPopover } from './EntryStatusPopover';
import { ENTRY_VERB_HELP } from './entryVerbHelp';
import { WithdrawMenuItem } from './WithdrawMenuItem';
import { formatTrialLabel } from './entryFormTrialSummary';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { CHANGE_HANDLER_OFFLINE_REASON } from '@/features/show-map/changeClassEligibility';
import { useEntryChangeClass } from './useEntryChangeClass';
import { EntryFormCheckedInChip, useEntryFormCheckInAction } from './useEntryFormCheckIn';

export const EntryListCard: React.FC<EntryListCardProps> = ({
  entries,
  onStatusChange,
  onCheckInStatusChange,
  onOpenArmbandDialog,
  hideAssignArmband,
  onOpenEditEntry,
  onCompEntry,
  onUncompEntry,
  onEntryRemoved,
  showCheckInStatus = true,
  matchingEntryIds,
  matchLabel = 'Search match',
  emailStatusMap,
  juniorDeclaredEntryIds,
  onResendEmail,
  isResendDisabled,
  hidePaymentBadge,
  hideHeader,
  onEntryRefunded,
  onEntryRestored,
  onPaymentRequested,
  lifecycleDecisionEmailStatusMap,
  onReviewLifecycleEmail,
  onPrepareCorrectionEmail,
}) => {
  const [withdrawalDialog, setWithdrawalDialog] = useState<{
    open: boolean;
    entryId: string | null;
  }>({ open: false, entryId: null });
  const [removeDialog, setRemoveDialog] = useState<{
    open: boolean;
    entry: EntryManagementEntry | null;
  }>({ open: false, entry: null });
  const [refundDialog, setRefundDialog] = useState<{
    open: boolean;
    entry: EntryManagementEntry | null;
  }>({ open: false, entry: null });
  const [requestPaymentDialog, setRequestPaymentDialog] = useState<{
    open: boolean;
    entry: EntryManagementEntry | null;
  }>({ open: false, entry: null });

  const isOnline = useIsOnline();
  const changeClass = useEntryChangeClass(entries[0]?.showId ?? '', entries, onEntryRestored);
  const checkInAction = useEntryFormCheckInAction();

  const openWithdrawalDialog = (entryId: string) => {
    setWithdrawalDialog({ open: true, entryId });
  };

  const confirmWithdrawal = ({ code, notes }: WithdrawalReasonChoice) => {
    const entryId = withdrawalDialog.entryId;
    if (entryId) {
      onStatusChange(entryId, EntryStatus.CANCELLED, notes || undefined, {
        withdrawalReasonCode: code,
      });
      // Withdrawn = refund due (April status model): chain straight into the
      // refund dialog when the entry was paid online and not yet refunded.
      // MYK9-639: the ROW is the run and carries the rooted money, so the gate
      // reads it directly; the dialog issues the refund against
      // `moneyRootEntryId`. No second resolver, and no caller has to hold the
      // right array -- `entries` here is the card's group, from which the
      // superseded source has already been removed, so a lookup would have
      // silently fallen back to the money-neutral row.
      const entry = entries.find(candidate => candidate.id === entryId);
      if (entry && isStripeRefundable(entry)) {
        setRefundDialog({ open: true, entry });
      }
    }
    setWithdrawalDialog({ open: false, entryId: null });
  };

  const entryList = (
    <div className="space-y-2">
      {entries.map(entry => (
        <div
          key={entry.id}
          className={cn(
            'rounded-lg border p-4 transition-colors hover:bg-muted/50',
            matchingEntryIds?.has(entry.id) && 'border-primary/50 bg-primary/5'
          )}
        >
          <div className="flex items-center gap-2 mb-1">
            <span className="font-semibold">{entry.dogName}</span>
            {matchingEntryIds?.has(entry.id) && (
              <span className="text-xs font-medium text-primary">{matchLabel}</span>
            )}

            {entry.armbandNumber ? (
              <button
                className="inline-flex min-h-11 cursor-pointer items-center gap-0.5 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onOpenArmbandDialog(entry)}
                // WCAG 2.5.3: the visible text is the armband number, so the
                // accessible name has to start with it.
                aria-label={`${entry.armbandNumber}, change armband for ${entry.dogName}`}
                title="Change armband"
              >
                <ArmbandBadge
                  armband={entry.armbandNumber}
                  className="h-7 min-w-7 rounded-md text-xs"
                />
                <ChevronDown className="h-3 w-3 text-muted-foreground" />
              </button>
            ) : hideAssignArmband?.(entry) ? null : (
              <button
                className="inline-flex min-h-11 items-center gap-1 rounded border border-dashed border-border/50 px-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onOpenArmbandDialog(entry)}
                aria-label={`Assign armband to ${entry.dogName}`}
              >
                <Hash className="h-3 w-3" aria-hidden />
                Assign
              </button>
            )}
            {/* The row menu is always present, whatever the entry's status or classes: Edit
                entry first (MYK9-928, when offered), Remove entry last (one Remove per row,
                in the row menu, through the shared dialog). */}
            <div className="ml-auto">
              <RowActionMenu
                size="touch"
                label={`Actions for ${entry.dogName}`}
                actions={[
                  {
                    id: 'edit',
                    label: 'Change handler…',
                    icon: <PencilLine />,
                    onSelect: () => onOpenEditEntry?.(entry),
                    hidden: !onOpenEditEntry,
                    disabled: !isOnline,
                    ...(!isOnline && { description: CHANGE_HANDLER_OFFLINE_REASON }),
                  },
                  checkInAction(entry),
                  changeClass.actionFor(entry),
                  {
                    id: 'remove',
                    label: 'Remove entry',
                    description: ENTRY_VERB_HELP.remove,
                    icon: <Trash2 />,
                    variant: 'destructive',
                    onSelect: () => setRemoveDialog({ open: true, entry }),
                  },
                ]}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground mb-2">
            <span>Owner: {entry.ownerName}</span>
            <span>Handler: {entry.handlerName}</span>
            <span>Fee: ${entry.totalFee}</span>

            {/* MYK9-879: the exhibitor declared the handler a junior at checkout and
                was charged the junior fee. Shown so the secretary can check it. The
                declaration lives on the entry that was PAID, so after a move-up it is
                read through the money root, exactly like the fee beside it. */}
            {(juniorDeclaredEntryIds?.has(entry.moneyRootEntryId ?? entry.id) ||
              juniorDeclaredEntryIds?.has(entry.id)) && (
              <Badge variant="outline" className="border-info text-info">
                Junior fee (declared)
              </Badge>
            )}

            {/* MYK9-639: this run was moved up and the entry holding its money
                is not in this read, so the fee above is the destination's own
                $0 -- say so rather than let it read as a settled figure. */}
            {entry.moneyRootUnresolved && (
              <Badge variant="outline" className="border-warning text-warning">
                Payment record not loaded
              </Badge>
            )}

            {entry.comped ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex items-center gap-1">
                    <Badge className="bg-info/10 text-info ">
                      <Gift className="h-3 w-3 mr-1" />
                      Free entry
                    </Badge>
                    {onUncompEntry && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="min-h-11 px-2 text-xs text-muted-foreground hover:text-destructive"
                        onClick={() => onUncompEntry(entry.id)}
                        aria-label={`Undo free entry for ${entry.dogName}`}
                      >
                        Undo
                      </Button>
                    )}
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  <p>{entry.compedReason || 'No reason provided'}</p>
                </TooltipContent>
              </Tooltip>
            ) : (
              onCompEntry &&
              isCompable(entry) && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="min-h-11 px-2 text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => onCompEntry(entry.id)}
                  aria-label={`Make free for ${entry.dogName}`}
                >
                  <Gift className="h-3 w-3 mr-1" />
                  Make free
                </Button>
              )
            )}

            {!hidePaymentBadge && getPaymentStatusBadge(getEffectivePaymentStatus(entry))}

            {emailStatusMap && (
              <EmailStatusIcon
                status={emailStatusMap[entry.registrationId]?.status}
                errorMessage={emailStatusMap[entry.registrationId]?.error_message}
                onResend={onResendEmail ? () => onResendEmail(entry.registrationId) : undefined}
                resendDisabled={isResendDisabled?.(entry.registrationId)}
              />
            )}

            {onReviewLifecycleEmail && onPrepareCorrectionEmail ? (
              <EntryDecisionEmailStatusBadge
                entry={entry}
                status={lifecycleDecisionEmailStatusMap?.[entry.id]}
                onReviewReady={onReviewLifecycleEmail}
                onPrepareCorrection={onPrepareCorrectionEmail}
              />
            ) : null}

            {entry.notes && (
              <Badge variant="outline" className="text-info ">
                <MessageSquare className="h-3 w-3 mr-1" />
                Notes
              </Badge>
            )}
          </div>

          <div className="space-y-1">
            {entry.classes.map(cls => {
              // MYK9-1107: the same class runs every day of a multi-day show, so the row
              // names its trial and day; the status chip carries it in its accessible name.
              const trialLabel = formatTrialLabel(cls.trialDate, cls.trialNumber);
              return (
                <div key={cls.id} className="flex items-center gap-2 text-sm flex-wrap">
                  <span className="text-muted-foreground font-medium min-w-[120px]">
                    {trialLabel && <span>{trialLabel}</span>}
                    {trialLabel && ' · '}
                    {cls.name}:
                  </span>

                  {/* Moved entries remain read-only; the status popover owns only
                    the frequent transitions and leaves check-in independent. */}
                  {entry.entryStatus === EntryStatus.MOVED ? (
                    <div className="flex items-center gap-1.5">
                      {getEntryStatusBadge(entry.entryStatus)}
                      {entry.notes && (
                        <span className="text-xs text-muted-foreground">{entry.notes}</span>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-0.5">
                      <EntryStatusPopover
                        entry={entry}
                        entryClassName={cls.name}
                        trialLabel={trialLabel}
                        onStatusChange={onStatusChange}
                        additionalContent={
                          <>
                            <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">
                              Other entry actions
                            </p>
                            <WithdrawMenuItem onSelect={() => openWithdrawalDialog(entry.id)} />
                            {(isPaymentRequestable(entry) || isStripeRefundable(entry)) && (
                              <>
                                <p className="mt-2 px-2 pb-1 text-xs font-medium text-muted-foreground">
                                  Payment
                                </p>
                                {isPaymentRequestable(entry) && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    data-status-popover-action
                                    className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                                    onClick={() => setRequestPaymentDialog({ open: true, entry })}
                                  >
                                    <CreditCard className="h-4 w-4" aria-hidden />
                                    Request payment…
                                  </button>
                                )}
                                {isStripeRefundable(entry) && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    data-status-popover-action
                                    className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                                    onClick={() =>
                                      setRefundDialog({
                                        open: true,
                                        // The row itself: it carries the rooted
                                        // figures to show AND `moneyRootEntryId`,
                                        // the row the refund is issued against.
                                        entry,
                                      })
                                    }
                                  >
                                    <CreditCard className="h-4 w-4" aria-hidden />
                                    Refund payment…
                                  </button>
                                )}
                              </>
                            )}
                          </>
                        }
                      />
                      {/* MYK9-632: WHICH act happened, and why. A withdrawal
                        carries one of the two recognised reasons; a pull carries
                        none by definition, and its refund is the club's call on
                        the Pull tab. Telling them apart is the point of the
                        issue — the secretary used to see "withdrawn" for an
                        entry the exhibitor was told would not be refunded. */}
                      {(entry.entryStatus === EntryStatus.CANCELLED ||
                        entry.entryStatus === EntryStatus.SCRATCHED) && (
                        <span className="text-xs text-muted-foreground pl-0.5">
                          {removalSummaryLine(entry)}
                        </span>
                      )}
                    </div>
                  )}

                  <EntryFormCheckedInChip cls={cls} />

                  {/* Check-in has its own high-throughput desk. Keep this legacy
                    control for callers that still need it, but do not duplicate
                    it inside the registration cockpit. */}
                  {showCheckInStatus && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded border border-border/40 px-1.5 transition-colors hover:border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          aria-label={`${getStatusDescriptor('entry', cls.checkInStatus || 'no-status').label}, change check-in status for ${entry.dogName} in ${cls.name}${trialLabel ? `, ${trialLabel}` : ''}`}
                        >
                          <CheckInStatusIndicator
                            status={cls.checkInStatus || 'no-status'}
                            size="sm"
                            showLabel={true}
                            showTooltip={false}
                          />
                          <ChevronDown className="h-3 w-3 text-muted-foreground" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        {CHECKIN_STATUSES.map(status => (
                          <DropdownMenuItem
                            key={status}
                            onClick={() => onCheckInStatusChange(entry, cls, status)}
                          >
                            {getStatusDescriptor('entry', status).label}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {entries.length === 0 && (
        <div className="text-center py-8 text-muted-foreground">
          <Users className="h-8 w-8 mx-auto mb-2 opacity-50" />
          <p>No entries match the current filters</p>
        </div>
      )}
    </div>
  );

  return (
    <TooltipProvider>
      {hideHeader ? (
        <div className="px-4 py-2">{entryList}</div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Entries ({entries.length})</CardTitle>
          </CardHeader>
          <CardContent>{entryList}</CardContent>
        </Card>
      )}
      {changeClass.dialog}
      <WithdrawalReasonDialog
        open={withdrawalDialog.open}
        onOpenChange={open =>
          setWithdrawalDialog(open ? prev => prev : { open: false, entryId: null })
        }
        onConfirm={confirmWithdrawal}
      />
      <RefundEntryDialog
        open={refundDialog.open}
        onOpenChange={open => setRefundDialog(open ? prev => prev : { open: false, entry: null })}
        entry={refundDialog.entry}
        onRefunded={() => onEntryRefunded?.()}
      />
      <RequestPaymentDialog
        open={requestPaymentDialog.open}
        onOpenChange={open =>
          setRequestPaymentDialog(open ? prev => prev : { open: false, entry: null })
        }
        entry={requestPaymentDialog.entry}
        onRequested={() => onPaymentRequested?.()}
      />
      {removeDialog.open && removeDialog.entry && (
        <DeleteObjectDialog
          open
          onOpenChange={open => !open && setRemoveDialog({ open: false, entry: null })}
          kind="entry"
          targets={[
            {
              id: removeDialog.entry.id,
              name: removeDialog.entry.dogName,
              detail: entryDeleteDetail({
                callName: removeDialog.entry.dogName,
                handlerName: removeDialog.entry.handlerName,
                className: removeDialog.entry.classes[0]?.name,
              }),
              context: { showId: removeDialog.entry.showId },
            },
          ]}
          onDeleted={({ deleted, alreadyGone }) => {
            for (const target of [...deleted, ...alreadyGone]) onEntryRemoved(target.id);
          }}
          onRestored={() => onEntryRestored?.()}
        />
      )}
    </TooltipProvider>
  );
};

export default EntryListCard;
