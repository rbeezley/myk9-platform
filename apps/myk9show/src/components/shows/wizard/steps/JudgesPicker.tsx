import React, { useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { X, Plus, GraduationCap } from 'lucide-react';
import { GroupedSearchablePopover } from '@/components/ui/grouped-searchable-popover';
import { groupPeopleForJudges, judgeCredentialForShow } from './ShowDetailsStep.helpers';
import { resolveConfiguredRegistryId } from '@/features/registries';
import type { User } from '@/types/user-types';
import type { ResolvedJudge } from './ShowDetailsStep.types';
import { NewJudgeForm, type CreateJudgeData } from './NewJudgeForm';
import { OrgAndJudgeNumberFields } from './OrgAndJudgeNumberFields';
import { JUDGES_WAIT_FOR_APPROVAL_TEXT } from '@/features/clubs/directoryWaitsForApproval';
import { SHOW_ADMIN_COPY } from '@/components/shows/showAdminErrorCopy';

export interface SaveCredentialsData {
  organization: string;
  judgeNumber: string;
  email: string;
}

export interface JudgesPickerProps {
  selectedJudges: ResolvedJudge[];
  people: User[];
  /**
   * The show's organization. On a configured registry the picker shows that
   * registry's judge number, never another organization's (MYK9-832).
   */
  showOrganization?: string | null | undefined;
  /** `created` names a judge made just now, whom `people` does not list yet (MYK9-3409). */
  onAddJudge: (personId: string, created?: { name: string; email: string }) => void;
  onRemoveJudge: (personId: string) => void;
  /**
   * Omit when the user cannot write judge qualifications: only people who already
   * have a judge number are offered, and nobody is asked for credentials.
   */
  onSaveCredentials?: ((personId: string, data: SaveCredentialsData) => Promise<void>) | undefined;
  /** Omit when the user cannot write judge qualifications: no "Add new judge" is offered. */
  onCreateJudge?: ((data: CreateJudgeData) => Promise<string>) | undefined;
  /** The club is not approved yet, which is why neither of the two above is passed. */
  waitsForApproval?: boolean | undefined;
}

type FormState = { type: 'none' } | { type: 'credentials'; person: User } | { type: 'new' };

const GROUP_QUALIFIED = 'qualified';
const GROUP_OTHERS = 'all';

/** The qualified badge: the show registry's number, or what is missing for it. */
function judgeBadgeLabel(judge: User, showOrganization: string | null | undefined): string {
  const registryId = resolveConfiguredRegistryId(showOrganization);
  const credential = judgeCredentialForShow(judge, showOrganization);
  if (registryId)
    return credential ? `${registryId} #${credential.number}` : `No ${registryId} number`;
  if (credential?.organization) return `${credential.organization} #${credential.number}`;
  if (credential) return `#${credential.number}`;
  const org = judge.judgeInfo?.qualifications[0]?.organization;
  return org || 'Qualified';
}

export const JudgesPicker: React.FC<JudgesPickerProps> = ({
  selectedJudges,
  people,
  showOrganization,
  onAddJudge,
  onRemoveJudge,
  onSaveCredentials,
  onCreateJudge,
  waitsForApproval,
}) => {
  const [open, setOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [formState, setFormState] = useState<FormState>({ type: 'none' });
  const registryId = resolveConfiguredRegistryId(showOrganization);
  const [org, setOrg] = useState<string>(registryId ?? 'AKC');
  const [judgeNumber, setJudgeNumber] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const selectedIds = useMemo(() => selectedJudges.map(j => j.id), [selectedJudges]);
  const { qualified, others } = useMemo(
    () => groupPeopleForJudges(people, selectedIds, searchTerm, showOrganization),
    [people, selectedIds, searchTerm, showOrganization]
  );

  // A chip for a judge the people list knows but who holds no credential for this registry.
  const hasRegistryCredential = (personId: string) => {
    const person = people.find(p => p.id === personId);
    return !person || Boolean(judgeCredentialForShow(person, showOrganization));
  };

  const offeredCount = onSaveCredentials
    ? qualified.length + others.length
    : qualified.filter(person => judgeCredentialForShow(person, showOrganization)).length;
  const showNoCredentialsLine =
    Boolean(registryId) && !onSaveCredentials && offeredCount === 0 && searchTerm === '';
  // Shown while searching too: a name that finds nothing is where the reader gets stuck.
  const emptyLine = waitsForApproval
    ? JUDGES_WAIT_FOR_APPROVAL_TEXT
    : showNoCredentialsLine
      ? `No one has ${registryId} credentials yet. A club admin can add them.`
      : null;

  const resetForm = () => {
    setFormState({ type: 'none' });
    setOrg(registryId ?? 'AKC');
    setJudgeNumber('');
    setEmail('');
    setSaveError(null);
  };

  const handleSelect = (person: User, groupKey: string) => {
    // On a configured registry the number must be that registry's own (MYK9-1580).
    const hasNumber = registryId
      ? Boolean(judgeCredentialForShow(person, showOrganization))
      : Boolean(person.judgeInfo?.judgeNumber);
    if (groupKey === GROUP_QUALIFIED && hasNumber) {
      onAddJudge(person.id);
    } else if (onSaveCredentials) {
      // Either not yet qualified, or qualified but missing a judge number —
      // collect credentials before adding.
      setFormState({ type: 'credentials', person });
      setEmail(person.email ?? '');
    }
  };

  const handleOpenNewForm = () => {
    setOpen(false);
    setFormState({ type: 'new' });
  };

  const handleSaveCredentials = async () => {
    if (formState.type !== 'credentials' || !onSaveCredentials) return;
    if (!judgeNumber.trim() || !email.trim()) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSaveCredentials(formState.person.id, {
        organization: registryId ?? org,
        judgeNumber: judgeNumber.trim(),
        email: email.trim(),
      });
      onAddJudge(formState.person.id);
      resetForm();
    } catch {
      setSaveError(SHOW_ADMIN_COPY.judgeCredentialsFailed);
    } finally {
      setSaving(false);
    }
  };

  const renderJudgeRow = (judge: User, groupKey: string) => (
    <div
      className="p-3 hover:bg-muted cursor-pointer border-b last:border-b-0"
      data-judge-row="true"
    >
      <div className="font-medium text-sm">
        {judge.firstName} {judge.lastName}
        {groupKey === GROUP_QUALIFIED && judge.judgeInfo && (
          <Badge
            variant="outline"
            className="ml-2 text-xs px-1.5 py-0 text-success border-success/30"
          >
            {judgeBadgeLabel(judge, showOrganization)}
          </Badge>
        )}
      </div>
      {judge.email && <div className="text-xs text-muted-foreground">{judge.email}</div>}
      {groupKey === GROUP_OTHERS && (
        <div className="text-xs text-muted-foreground italic">Tap to add credentials</div>
      )}
    </div>
  );

  const credPerson = formState.type === 'credentials' ? formState.person : null;
  const canSaveCredentials = judgeNumber.trim() !== '' && email.trim() !== '';

  return (
    <div className="space-y-3">
      <Label htmlFor="judges-picker-trigger" className="flex items-center gap-1.5">
        <GraduationCap className="h-4 w-4" />
        Show Judges
      </Label>

      {/* Selected judge chips */}
      {selectedJudges.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {selectedJudges.map(judge => (
            <Badge
              key={judge.id}
              variant="secondary"
              className="flex items-center gap-1.5 py-1.5 px-3 text-sm"
            >
              <span>{judge.name}</span>
              {registryId && !hasRegistryCredential(judge.id) && (
                <span className="text-warning text-xs">No {registryId} credentials</span>
              )}
              {judge.judgeNumber && (
                <span className="text-muted-foreground text-xs">
                  {judge.organization ? `${judge.organization} ` : ''}#{judge.judgeNumber}
                </span>
              )}
              <button
                type="button"
                aria-label={`Remove ${judge.name}`}
                onClick={() => onRemoveJudge(judge.id)}
                className="ml-1 hover:text-destructive transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </Badge>
          ))}
        </div>
      )}

      {/* Search popover */}
      {formState.type === 'none' && (
        <GroupedSearchablePopover<User>
          id="judges-picker-trigger"
          open={open}
          onOpenChange={setOpen}
          triggerLabel={
            selectedJudges.length > 0
              ? `${selectedJudges.length} judge${selectedJudges.length !== 1 ? 's' : ''} selected (add more)`
              : 'Search and add judges'
          }
          searchPlaceholder="Search by name or judge number…"
          searchTerm={searchTerm}
          onSearchChange={setSearchTerm}
          groups={[
            {
              groupKey: GROUP_QUALIFIED,
              label: 'Qualified Judges: Credentials on File',
              // Without the right to write qualifications, a person missing a judge
              // number cannot be completed here, so they are not offered.
              items: onSaveCredentials
                ? qualified
                : qualified.filter(person =>
                    registryId
                      ? judgeCredentialForShow(person, showOrganization)
                      : person.judgeInfo?.judgeNumber
                  ),
            },
            {
              groupKey: GROUP_OTHERS,
              label: registryId
                ? `Other People: No ${registryId} Credentials Yet`
                : 'All People: No Credentials Yet',
              items: onSaveCredentials ? others : [],
            },
          ]}
          renderItem={renderJudgeRow}
          selectedItemIds={selectedIds}
          onSelect={handleSelect}
          footer={
            (emptyLine || onCreateJudge) && (
              <>
                {emptyLine && <p className="p-3 text-sm text-muted-foreground">{emptyLine}</p>}
                {onCreateJudge && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start text-muted-foreground hover:text-primary"
                    onClick={handleOpenNewForm}
                  >
                    <Plus className="mr-2 h-3.5 w-3.5" />
                    Add new judge
                    <span className="ml-1 text-xs opacity-60">(person not in system)</span>
                  </Button>
                )}
              </>
            )
          }
        />
      )}

      {/* Credentials form — existing person */}
      {formState.type === 'credentials' && credPerson && onSaveCredentials && (
        <div className="rounded-lg border border-border bg-muted/40 p-4 space-y-3">
          <div>
            <p className="text-sm font-semibold">
              Add Judge Credentials: {credPerson.firstName} {credPerson.lastName}
            </p>
            <p className="text-xs text-success mt-1">
              Adding credentials to {credPerson.firstName}&apos;s existing profile. No duplicate
              record will be created.
            </p>
          </div>
          <OrgAndJudgeNumberFields
            idPrefix="judge-cred"
            org={org}
            setOrg={setOrg}
            judgeNumber={judgeNumber}
            setJudgeNumber={setJudgeNumber}
            {...(registryId && { lockedOrg: registryId })}
          />
          <div className="space-y-1">
            <Label htmlFor="judge-cred-email" className="text-xs">
              Email *
            </Label>
            <Input
              id="judge-cred-email"
              placeholder="email@example.com"
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          {saveError && <p className="text-xs text-destructive">{saveError}</p>}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetForm}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!canSaveCredentials || saving}
              onClick={handleSaveCredentials}
              className="w-full sm:w-auto"
            >
              Save &amp; Add to Show
            </Button>
          </div>
        </div>
      )}

      {/* New judge form — person not in system */}
      {formState.type === 'new' && onCreateJudge && (
        <NewJudgeForm
          onSubmit={async data => {
            // The wizard picker stays mounted for the whole create, so it may own
            // the assignment itself.
            onAddJudge(await onCreateJudge(data), {
              name: `${data.firstName} ${data.lastName}`,
              email: data.email,
            });
            resetForm();
          }}
          onCancel={resetForm}
          {...(registryId && { lockedOrg: registryId })}
        />
      )}
    </div>
  );
};
