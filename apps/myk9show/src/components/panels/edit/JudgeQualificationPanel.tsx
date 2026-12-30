import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { SlideOverPanel } from '@/components/panels/SlideOverPanel';
import { Button } from '@/components/ui/button';
import { Plus, Award, Save } from 'lucide-react';
import { DiscardChangesDialog } from './DiscardChangesDialog';
import { QualificationsReadNotice } from './QualificationsReadNotice';
import { QualificationCard } from './QualificationCard';
import { mapDbToUiQualification, mapUiToDbQualification } from './judgeQualificationMapping';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useRBAC } from '@/hooks/useRBAC';
import { UserRole } from '@/types/auth-types';
import { useJudgeQualifications, judgeQueryKeys } from '@/hooks/queries/useJudgeDatabase';
import { getQualificationsReadState } from '@/features/judges/qualificationsReadState';
import { useCanWriteJudgeQualifications } from '@/features/judges/canWriteJudgeQualifications';
import { useMayWriteJudgeQualifications } from '@/features/clubs/approvalGatedWrites';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import type { JudgeQualification } from '@/types/user-types';
import { logger } from '@/services/LoggingService';
import { notifications } from '@/lib/notifications';
import { getErrorMessage } from '@myk9/core';
import { replaceJudgeQualifications } from '@/services/database/judges';

interface JudgeQualificationPanelProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  userName: string;
  onSaved?: () => void;
}

export const JudgeQualificationPanel: React.FC<JudgeQualificationPanelProps> = ({
  open,
  onClose,
  userId,
  userName,
  onSaved,
}) => {
  const { user: currentUser, hasRole } = useAuthContext();
  const { hasPermission } = useRBAC();
  const isQualificationWriter = useCanWriteJudgeQualifications();
  const approved = useMayWriteJudgeQualifications();
  const queryClient = useQueryClient();

  // Fetch qualifications from DB using shared hook (returns a stable [] when
  // the query is idle so the useMemo dep stays stable).
  // MYK9-2382: a save replaces the whole list, so it waits until the list has loaded.
  const query = useJudgeQualifications(userId);
  const { data: dbQualifications, refetch } = query;
  // MYK9-2394: the form shows only on a fresh, confirmed read; otherwise loading or retry.
  const readState = getQualificationsReadState(query);
  const listLoaded = readState === 'ready';

  // MYK9-3763: a secretary changes or removes only what they added; a site admin, anything.
  // The server refuses the rest; this keeps those rows read-only and sent back as "keep".
  const lockedIds = useMemo(() => {
    if (hasRole(UserRole.SITE_ADMIN)) return new Set<string>();
    return new Set(
      dbQualifications
        // undefined: the database has no such column yet, so nothing to enforce.
        .filter(q => q.added_by !== undefined && q.added_by !== currentUser?.id)
        .map(q => q.id)
    );
  }, [dbQualifications, hasRole, currentUser?.id]);

  // Map DB-shaped data to UI-shaped data for form editing.
  const fetchedQualifications = useMemo(
    () => dbQualifications.map(mapDbToUiQualification),
    [dbQualifications]
  );

  // Local state for qualifications (editable copy)
  const [qualifications, setQualifications] = useState<JudgeQualification[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);

  // Derive change tracking from comparing local edits to fetched data
  const hasChanges =
    qualifications.length !== fetchedQualifications.length ||
    JSON.stringify(qualifications) !== JSON.stringify(fetchedQualifications);

  // Check if current user can edit judge qualifications
  const canEditQualifications = useCallback(() => {
    // The fallbacks below must not reopen editing the server refuses (MYK9-3435).
    if (!approved) return false;
    if (isQualificationWriter || hasPermission('admin:manage')) return true;
    if (hasPermission('show:manage')) return true;
    if (userId && currentUser?.id === userId) {
      return hasPermission('judge:manage_qualifications') || hasPermission('user:update');
    }
    return false;
  }, [approved, isQualificationWriter, hasPermission, userId, currentUser?.id]);

  // Sync fetched qualifications into local state when query data changes
  useEffect(() => {
    setQualifications(fetchedQualifications);
  }, [fetchedQualifications]);

  // Add a new qualification
  const addQualification = useCallback(() => {
    const newQualification: JudgeQualification = {
      judgeNumber: '',
      organization: 'AKC',
      level: '',
      disciplines: [],
      dateObtained: null,
      expirationDate: null,
      showTypes: [],
      certificationDate: new Date().toISOString().split('T')[0],
      status: 'Active',
    };
    setQualifications(prev => [...prev, newQualification]);
  }, []);

  // Update a qualification
  const updateQualification = useCallback((index: number, updates: Partial<JudgeQualification>) => {
    setQualifications(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], ...updates };
      return updated;
    });
  }, []);

  // Remove a qualification
  const removeQualification = useCallback((index: number) => {
    setQualifications(prev => prev.filter((_, i) => i !== index));
  }, []);

  // Toggle show type for a qualification
  const toggleShowType = useCallback((qualIndex: number, showType: string) => {
    setQualifications(prev => {
      const updated = [...prev];
      const qual = updated[qualIndex];
      const currentTypes = qual.showTypes || [];
      const newShowTypes = currentTypes.includes(showType)
        ? currentTypes.filter(t => t !== showType)
        : [...currentTypes, showType];
      updated[qualIndex] = { ...qual, showTypes: newShowTypes, disciplines: newShowTypes };
      return updated;
    });
  }, []);

  // Save qualifications — panel owns persistence since it always has the full list
  const handleSave = async () => {
    if (!listLoaded) return;
    try {
      setIsLoading(true);

      await replaceJudgeQualifications(
        userId,
        qualifications.map(qual =>
          qual.id && lockedIds.has(qual.id)
            ? { id: qual.id, person_id: userId, keep: true as const }
            : mapUiToDbQualification(qual, userId)
        )
      );

      // Invalidate caches so the store and queries pick up the new data
      queryClient.invalidateQueries({ queryKey: judgeQueryKeys.qualificationsByJudge(userId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.users.detail(userId) });
      // Edit show > Judges and Assign judge list judges from this query (MYK9-2382).
      queryClient.invalidateQueries({ queryKey: ['judges', 'withQualifications'] });

      onSaved?.();
      onClose();
    } catch (error) {
      logger.error('Failed to save qualifications:', 'components', {}, error as Error);
      notifications.error('Failed to save qualifications', {
        description: getErrorMessage(error),
      });
    } finally {
      setIsLoading(false);
    }
  };

  // Handle close with unsaved changes
  const handleClose = () => {
    if (hasChanges) {
      setShowDiscardDialog(true);
      return;
    }
    onClose();
  };

  const handleConfirmDiscard = () => {
    setShowDiscardDialog(false);
    setQualifications(fetchedQualifications);
    onClose();
  };

  // Early return if no permission
  if (!canEditQualifications()) {
    return (
      <SlideOverPanel
        open={open}
        onClose={onClose}
        title="Judge Qualifications"
        subtitle={`${userName} - View Only`}
        size="lg"
      >
        <div className="p-6">
          <div className="text-center py-8">
            <Award className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-medium text-foreground mb-2">Access Restricted</h3>
            <p className="text-sm text-muted-foreground">
              You don't have permission to edit judge qualifications for this user.
            </p>
          </div>
        </div>
      </SlideOverPanel>
    );
  }

  const footer = (
    <div className="flex items-center justify-between w-full">
      <div className="text-sm text-muted-foreground">
        {hasChanges && (
          <span className="flex items-center gap-2">
            <div className="h-2 w-2 rounded-full bg-amber-500" />
            Unsaved changes
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button variant="outline" onClick={handleClose} disabled={isLoading}>
          Cancel
        </Button>
        <Button
          onClick={handleSave}
          disabled={!hasChanges || isLoading || !listLoaded}
          className="gap-2"
        >
          <Save className="h-4 w-4" />
          Save Changes
        </Button>
      </div>
    </div>
  );

  return (
    <SlideOverPanel
      open={open}
      onClose={handleClose}
      title="Judge Qualifications"
      subtitle={`Managing qualifications for ${userName}`}
      size="xl"
      loading={isLoading}
      footer={footer}
    >
      <div className="flex flex-col h-full">
        {/* Header Info */}
        <div className="flex-shrink-0 bg-muted/5 border-b px-6 py-4">
          <div className="flex items-center gap-3">
            <Award className="h-5 w-5 text-primary" />
            <div>
              <h3 className="font-medium text-foreground">Judge Certification Management</h3>
              <p className="text-sm text-muted-foreground">
                Add, edit, or remove judge qualifications and certifications
              </p>
            </div>
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-auto">
          {!listLoaded ? (
            <QualificationsReadNotice state={readState} onRetry={() => void refetch()} />
          ) : (
            <div className="p-6 space-y-6">
              {/* Qualifications List */}
              <div className="space-y-4">
                {qualifications.length > 0 ? (
                  qualifications.map((qual, index) => (
                    <QualificationCard
                      key={index}
                      qualification={qual}
                      index={index}
                      onUpdate={updateQualification}
                      onRemove={removeQualification}
                      onToggleShowType={toggleShowType}
                      locked={!!qual.id && lockedIds.has(qual.id)}
                    />
                  ))
                ) : (
                  <div className="text-center py-12">
                    <Award className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                    <h3 className="text-lg font-medium text-foreground mb-2">No Qualifications</h3>
                    <p className="text-sm text-muted-foreground mb-6">
                      This user has no judge qualifications yet. Add their first qualification to
                      get started.
                    </p>
                    <Button onClick={addQualification} className="gap-2">
                      <Plus className="h-4 w-4" />
                      Add First Qualification
                    </Button>
                  </div>
                )}
              </div>

              {/* Add Button (if qualifications exist) */}
              {qualifications.length > 0 && (
                <Button
                  variant="outline"
                  onClick={addQualification}
                  className="w-full bg-transparent bg-gradient-to-r from-primary/5 to-secondary/5 border-primary/20 hover:from-primary/10 hover:to-secondary/10 hover:border-primary/30 transition-all duration-300"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Add Another Qualification
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      <DiscardChangesDialog
        open={showDiscardDialog}
        onOpenChange={setShowDiscardDialog}
        onDiscard={handleConfirmDiscard}
      />
    </SlideOverPanel>
  );
};

export default JudgeQualificationPanel;
