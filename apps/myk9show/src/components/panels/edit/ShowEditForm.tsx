/**
 * ShowEditForm - Internal form component for ShowEditPanel
 *
 * Renders the sectioned form (Basic Info, Trials & dates, Officials, Judges, Fees, Venue & policies, Waitlist & draw, Premium)
 * using the EditPanel context for data and update callbacks.
 */

import React, { useCallback, useEffect, useMemo } from 'react';
import { useEditPanel } from './useEditPanel';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CalendarDays, Users } from 'lucide-react';
import { useTemplateStore } from '@/store/templateStore';
import { useClubStore } from '@/store/clubStore';
import { useUserStore } from '@/store/userStore';
import { ShowOfficialsEditor } from './ShowOfficialsEditor';
import type { ShowEditFormData } from './ShowEditPanel.types';
import { ShowEditBasicInfoTab } from './ShowEditBasicInfoTab';
import { ShowEditFeesTab } from './ShowEditFeesTab';
import { ShowEditPremiumTab } from './ShowEditPremiumTab';
import { premiumOrgOf } from '@/features/premium/premiumOrg';
import { ShowEditVenueTab } from './ShowEditVenueTab';
import { ShowEditWaitlistTab } from './ShowEditWaitlistTab';
import { ShowEditJudgesSection } from './ShowEditJudgesSection';
import { ShowEditTrialDates } from './ShowEditTrialDates';
import { PanelSection, PanelSectionLayout } from './sections/PanelSections';
import {
  usePanelSections,
  type SectionMemory,
  type SectionRequest,
} from './sections/usePanelSections';
import { SHOW_EDIT_SECTIONS } from './showEditSections';
import { SHOW_EDIT_TABS, type ShowEditTab } from '@/components/shows/showEditRoutes';

interface ShowEditFormProps {
  /** Where to scroll to: a deep link (F4/F12) or a failed Save (MYK9-931). */
  sectionRequest?: SectionRequest<ShowEditTab> | null | undefined;
  onSectionRequestHandled?: (() => void) | undefined;
  /** Held by the panel so the place survives the form being swapped out during a save. */
  sectionMemory?: SectionMemory<ShowEditTab> | undefined;
  /** The show's status when the panel opened; gates the Basic Info section's
   * "Published" option (MYK9-579). */
  initialStatus?: string | undefined;
  /** The organization saved on the show; the Premium section's Regenerate builds from it. */
  savedOrganization?: string | undefined;
  /** The show as saved; the Premium section compares the narrative inputs against it (MYK9-2280). */
  savedFormData?: ShowEditFormData | undefined;
  /** Opens a trial's Edit Trial from the Trials & dates section (MYK9-2375). */
  onEditTrial?: ((trialId: string) => void) | undefined;
  /** Moves every trial together from the Trials & dates section (MYK9-3282). */
  onMoveAllTrials?: (() => void) | undefined;
  /** Opens Select classes from the Judges section (MYK9-3661). */
  onAssignJudges?: (() => void) | undefined;
  /** Passed to the Premium section: true while a Regenerate is pending (MYK9-2144). */
  onPremiumPendingChange?: ((pending: boolean) => void) | undefined;
  onPremiumEditedChange?: ((edited: boolean) => void) | undefined;
}

/** The entry dates this form has changed: a card saved with them is checked against them. */
function changedEntryWindow(data: ShowEditFormData, saved: ShowEditFormData | undefined) {
  const changed = (key: 'entryOpenDate' | 'entryOpenTime' | 'entryCloseDate' | 'entryCloseTime') =>
    saved && data[key] !== saved[key] ? data[key] || undefined : undefined;
  return {
    entryOpenDate: changed('entryOpenDate'),
    entryOpenTime: changed('entryOpenTime'),
    entryCloseDate: changed('entryCloseDate'),
    entryCloseTime: changed('entryCloseTime'),
  };
}

export const ShowEditForm: React.FC<ShowEditFormProps> = ({
  sectionRequest,
  onSectionRequestHandled,
  sectionMemory,
  initialStatus,
  savedOrganization,
  savedFormData,
  onEditTrial,
  onMoveAllTrials,
  onAssignJudges,
  onPremiumPendingChange,
  onPremiumEditedChange,
}) => {
  const { data, form } = useEditPanel<ShowEditFormData>();

  // Store data
  const { templates } = useTemplateStore();
  const { clubs, loadClubs } = useClubStore();
  const { people, loadUsers } = useUserStore();

  // Ensure clubs and people are loaded when the form opens
  useEffect(() => {
    if (clubs.length === 0) loadClubs();
    if (people.length === 0) loadUsers();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- load once on mount

  // Handle input changes
  const handleInputChange = useCallback(
    (field: keyof ShowEditFormData) =>
      (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        form?.setValue(field, e.target.value);
      },
    [form]
  );

  // Handle select changes
  const handleSelectChange = useCallback(
    (field: keyof ShowEditFormData) => (value: string) => {
      form?.setValue(field, value);
    },
    [form]
  );

  // Handle checkbox changes
  const handleCheckboxChange = useCallback(
    (field: keyof ShowEditFormData) => (checked: boolean) => {
      form?.setValue(field, checked);
    },
    [form]
  );

  const handleValueChange = useCallback(
    <K extends keyof ShowEditFormData>(field: K) =>
      (value: ShowEditFormData[K]) => {
        form?.setValue(field, value);
      },
    [form]
  );

  // Get available show types from active templates
  const availableShowTypes = useMemo(() => {
    const showTypesSet = new Set<string>();

    templates
      .filter(template => template.isActive)
      .forEach(template => {
        let trialType: string;
        if (typeof template.trialType === 'object') {
          trialType = String(Object.values(template.trialType)[0] || '');
        } else {
          trialType = String(template.trialType || '');
        }

        if (trialType && trialType.trim() !== '') {
          showTypesSet.add(trialType);
        }
      });

    return Array.from(showTypesSet).sort();
  }, [templates]);

  const { containerRef, current, visited, jumpTo } = usePanelSections(
    SHOW_EDIT_TABS,
    sectionRequest,
    onSectionRequestHandled,
    sectionMemory
  );

  return (
    <div className="space-y-6 p-6">
      <PanelSectionLayout
        items={SHOW_EDIT_SECTIONS}
        current={current}
        onJump={jumpTo}
        containerRef={containerRef}
      >
        <ShowEditBasicInfoTab
          data={data}
          form={form}
          availableShowTypes={availableShowTypes}
          clubs={clubs}
          handleInputChange={handleInputChange}
          handleSelectChange={handleSelectChange}
          initialStatus={initialStatus}
        />

        <PanelSection section="trials" aria-label="Trials & dates">
          <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarDays className="h-5 w-5" />
                Trials &amp; dates
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ShowEditTrialDates
                showId={data.id}
                onEditTrial={onEditTrial}
                onMoveAll={onMoveAllTrials}
              />
            </CardContent>
          </Card>
        </PanelSection>

        {/* Officials */}
        <PanelSection section="personnel" aria-label="Officials">
          <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5" />
                Officials
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {data.id ? (
                <ShowOfficialsEditor showId={data.id as string} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Save the show first to assign officials.
                </p>
              )}
            </CardContent>
          </Card>
        </PanelSection>

        <ShowEditJudgesSection reached={visited.has('judges')} onAssignJudges={onAssignJudges} />

        <ShowEditFeesTab
          data={data}
          form={form}
          handleCheckboxChange={handleCheckboxChange}
          onOpenTrials={onEditTrial ? () => jumpTo('trials') : undefined}
        />

        <ShowEditVenueTab
          showId={typeof data.id === 'string' && data.id.length > 0 ? data.id : undefined}
          showStatus={initialStatus ?? data.status}
        />

        <ShowEditWaitlistTab
          showId={typeof data.id === 'string' && data.id.length > 0 ? data.id : undefined}
          draftWindow={changedEntryWindow(data, savedFormData)}
        />

        <ShowEditPremiumTab
          data={data}
          clubId={data.clubId}
          showOrg={premiumOrgOf(data.organization)}
          savedOrganization={savedOrganization}
          savedFormData={savedFormData}
          isActive={visited.has('premium')}
          isCurrent={current === 'premium'}
          handleCheckboxChange={handleCheckboxChange}
          handleValueChange={handleValueChange}
          {...(onPremiumPendingChange ? { onPremiumPendingChange } : {})}
          {...(onPremiumEditedChange ? { onPremiumEditedChange } : {})}
        />
      </PanelSectionLayout>
    </div>
  );
};
