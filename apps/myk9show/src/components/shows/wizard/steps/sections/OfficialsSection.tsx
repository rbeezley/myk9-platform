import React from 'react';
import { UserRole } from '@/types/auth-types';
import { OfficialPicker } from '../OfficialPicker';
import { JudgesPicker } from '../JudgesPicker';
import { SectionHeading } from './SectionHeading';
import { DirectoryWaitsForApprovalNote } from '@/features/clubs/DirectoryWaitsForApprovalNote';

interface OfficialsSectionProps {
  people: React.ComponentProps<typeof OfficialPicker>['people'];
  peopleLoading: boolean;
  selectedChairmanId: string | undefined;
  selectedSecretaryId: string | undefined;
  /** Show the "You" badge on the secretary picker when it's the logged-in user. */
  secretaryIsSelf: boolean;
  selectedJudges: React.ComponentProps<typeof JudgesPicker>['selectedJudges'];
  /** The show's organization, so judges show that registry's number (MYK9-832). */
  showOrganization?: string | null | undefined;
  onOpenOfficialPicker: () => void;
  onSelectChairman: (id: string) => void;
  onSelectSecretary: (id: string) => void;
  onCreatePerson: React.ComponentProps<typeof OfficialPicker>['onCreatePerson'];
  onAddJudge: React.ComponentProps<typeof JudgesPicker>['onAddJudge'];
  onRemoveJudge: React.ComponentProps<typeof JudgesPicker>['onRemoveJudge'];
  onSaveCredentials?: React.ComponentProps<typeof JudgesPicker>['onSaveCredentials'];
  onCreateJudge?: React.ComponentProps<typeof JudgesPicker>['onCreateJudge'];
  waitsForApproval?: React.ComponentProps<typeof JudgesPicker>['waitsForApproval'];
}

/* ------------------------------------------------------------------ */
/*  Officials — the people running the show: chairman, secretary, and  */
/*  judges. Judges used to sit under their own bare heading; grouping  */
/*  them here keeps every "who" in one place.                          */
/* ------------------------------------------------------------------ */

export const OfficialsSection: React.FC<OfficialsSectionProps> = ({
  people,
  peopleLoading,
  selectedChairmanId,
  selectedSecretaryId,
  secretaryIsSelf,
  selectedJudges,
  showOrganization,
  onOpenOfficialPicker,
  onSelectChairman,
  onSelectSecretary,
  onCreatePerson,
  onAddJudge,
  onRemoveJudge,
  onSaveCredentials,
  onCreateJudge,
  waitsForApproval,
}) => (
  <div>
    <SectionHeading>Show officials</SectionHeading>
    <DirectoryWaitsForApprovalNote className="mb-4" />
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <OfficialPicker
          label="Trial Chair"
          required
          selectedPersonId={selectedChairmanId}
          people={people}
          suggestedRoles={[UserRole.CHAIRMAN, UserRole.CLUB_ADMIN]}
          loading={peopleLoading}
          excludePersonIds={selectedSecretaryId ? [selectedSecretaryId] : []}
          excludedRoleLabel="Secretary"
          onOpen={onOpenOfficialPicker}
          onSelect={onSelectChairman}
          onCreatePerson={onCreatePerson}
        />
        <OfficialPicker
          label="Trial Secretary"
          required
          selectedPersonId={selectedSecretaryId}
          people={people}
          suggestedRoles={[UserRole.SECRETARY]}
          loading={peopleLoading}
          excludePersonIds={selectedChairmanId ? [selectedChairmanId] : []}
          excludedRoleLabel="Chair"
          {...(secretaryIsSelf ? { autoFillBadge: 'You' } : {})}
          onOpen={onOpenOfficialPicker}
          onSelect={onSelectSecretary}
          onCreatePerson={onCreatePerson}
        />
      </div>

      <div>
        <JudgesPicker
          selectedJudges={selectedJudges}
          people={people}
          showOrganization={showOrganization}
          onAddJudge={onAddJudge}
          onRemoveJudge={onRemoveJudge}
          onSaveCredentials={onSaveCredentials}
          onCreateJudge={onCreateJudge}
          waitsForApproval={waitsForApproval}
        />
        <p className="text-xs text-muted-foreground mt-3">
          Judges added here will be available for class assignment in the next steps.
        </p>
      </div>
    </div>
  </div>
);
