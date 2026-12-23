import React, { useState, useMemo } from 'react';
import { toast } from 'sonner';
import SectionCard from '@/components/common/SectionCard';
import AchievementDialog, { type AchievementValues } from './AchievementDialog';
import AchievementDetailsDialog from './AchievementDetailsDialog';
import ThreeDotMenu from '@/components/ui/ThreeDotMenu';
import { formatDateMMDDYYYY } from '@/utils/dateFormat';
import { getInitials } from '@/lib/utils';
import type { Achievement as SimpleAchievement } from '@/types/achievement-types';
import type { Achievement as DbAchievement } from '@/types/achievement';
import {
  useAchievements,
  useCreateAchievement,
  useUpdateAchievement,
  useDeleteAchievement,
} from '@/hooks/queries/useAchievementsDatabase';
import { Eye, Pencil, Trash2, Trophy } from 'lucide-react';
import { Skeleton } from '@/components/common/SkeletonLoaders';

interface AchievementsSectionProps {
  dogId: string;
  /** The same write permission that gates Add. */
  canWrite: boolean;
  addDialogOpen: boolean;
  setAddDialogOpen: (open: boolean) => void;
}

/** Map DB Achievement → simple display type for existing dialogs */
function toSimple(a: DbAchievement): SimpleAchievement & { registry: string | null } {
  return {
    id: a.id,
    title: a.title,
    date: a.date_earned,
    description: a.notes ?? '',
    // The add form files everything under 'Other', which names no registry.
    registry: a.organization && a.organization !== 'Other' ? a.organization : null,
  };
}

const AchievementsSection: React.FC<AchievementsSectionProps> = ({
  dogId,
  canWrite,
  addDialogOpen,
  setAddDialogOpen,
}) => {
  const { data: dbAchievements = [], isLoading } = useAchievements(dogId);
  const createMutation = useCreateAchievement();
  const updateMutation = useUpdateAchievement();
  const deleteMutation = useDeleteAchievement();
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [viewDialogOpen, setViewDialogOpen] = useState(false);
  const [selectedAchievement, setSelectedAchievement] = useState<SimpleAchievement | null>(null);

  const achievements = useMemo(() => dbAchievements.map(toSimple), [dbAchievements]);

  const handleAdd = (values: AchievementValues) =>
    createMutation.mutateAsync({
      dog_id: dogId,
      title: values.title,
      date_earned: values.date,
      notes: values.description,
      achievement_type: 'Title',
      organization: 'Other',
    });

  const handleEdit = (id: string, values: AchievementValues) =>
    updateMutation.mutateAsync({
      id,
      title: values.title,
      date_earned: values.date,
      notes: values.description,
    });

  const handleDelete = (id: string) => {
    deleteMutation.mutate(
      { id, dogId },
      { onError: () => toast.error("We couldn't delete that achievement. Please try again.") }
    );
  };

  if (isLoading) {
    return (
      <div role="status" aria-label="Loading achievements" className="bg-card rounded-xl p-6">
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-36 rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  // Mounted in both branches: a dog's first achievement is added from the empty state.
  const addDialog = canWrite && addDialogOpen && (
    <AchievementDialog onClose={() => setAddDialogOpen(false)} onSave={handleAdd} />
  );

  if (achievements.length === 0) {
    return (
      <div className="bg-card rounded-xl p-6 flex flex-col items-center justify-center py-12 text-muted-foreground gap-3">
        <Trophy className="w-10 h-10 opacity-40" />
        <p className="text-sm">No achievements yet.</p>
        {addDialog}
      </div>
    );
  }

  return (
    <div className="bg-card rounded-xl p-6">
      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {achievements.map(ach => (
          <SectionCard key={ach.id} className="flex flex-col gap-2 relative">
            <div className="absolute top-4 right-4 z-10">
              <ThreeDotMenu
                items={[
                  {
                    label: 'View Details',
                    icon: <Eye className="w-4 h-4 mr-2" />,
                    onClick: () => {
                      setSelectedAchievement(ach);
                      setViewDialogOpen(true);
                    },
                  },
                  ...(canWrite
                    ? [
                        {
                          label: 'Edit',
                          icon: <Pencil className="w-4 h-4 mr-2" />,
                          onClick: () => {
                            setSelectedAchievement(ach);
                            setEditDialogOpen(true);
                          },
                        },
                        {
                          label: 'Delete',
                          icon: <Trash2 className="w-4 h-4 mr-2 text-destructive" />,
                          onClick: () => handleDelete(ach.id),
                          className: 'text-destructive hover:text-destructive',
                        },
                      ]
                    : []),
                ]}
              />
            </div>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                <span className="text-xs font-medium text-primary">{getInitials(ach.title)}</span>
              </div>
              <h3 className="font-medium">{ach.title}</h3>
            </div>
            <p className="text-sm text-muted-foreground line-clamp-2">{ach.description}</p>
            <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
              {ach.registry && <span>{ach.registry}</span>}
              {ach.date ? formatDateMMDDYYYY(ach.date) : 'No date'}
            </div>
          </SectionCard>
        ))}
      </div>
      {addDialog}
      {canWrite && editDialogOpen && selectedAchievement && (
        <AchievementDialog
          achievement={selectedAchievement}
          onClose={() => setEditDialogOpen(false)}
          onSave={values => handleEdit(selectedAchievement.id, values)}
        />
      )}
      <AchievementDetailsDialog
        open={viewDialogOpen}
        onClose={() => setViewDialogOpen(false)}
        achievement={selectedAchievement}
      />
    </div>
  );
};

export default AchievementsSection;
