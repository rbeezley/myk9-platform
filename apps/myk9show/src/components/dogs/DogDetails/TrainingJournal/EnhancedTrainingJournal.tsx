import { useState } from 'react';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'framer-motion';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ListFilterBar, ListResultLine } from '@/components/list-toolkit';
import TrainingDeleteConfirmDialog from './TrainingDeleteConfirmDialog';
import { TrainingEntryForm } from './TrainingEntryForm';
import { progressLabels } from './TrainingJournal.constants';
import { BookOpen, Plus, Calendar, Clock, Image, TrendingUp, Award, Trash2 } from 'lucide-react';
import { SafeHTML } from '@/utils/sanitization';
import { TrainingProgressReportDialog } from './TrainingProgressReportDialog';
import { TrainingGoalsDialog } from './TrainingGoalsDialog';
import { detailTags } from './trainingDetails';
import type { TrainingDetails, TrainingGoal } from '@/types/training';

export interface TrainingEntry {
  id: string;
  title: string;
  content: string;
  date: Date;
  duration: number; // minutes
  skills: string[];
  progress: 'excellent' | 'good' | 'fair' | 'needs_work';
  photos: string[];
  notes?: string;
  details?: TrainingDetails | null;
}

interface EnhancedTrainingJournalProps {
  entries: TrainingEntry[];
  goals?: TrainingGoal[];
  onAddEntry?: (entry: Omit<TrainingEntry, 'id'>) => void;
  onUpdateEntry?: (id: string, entry: Partial<TrainingEntry>) => void;
  onDeleteEntry?: (id: string) => Promise<void> | void;
  onCreateGoal?: (goal: {
    title: string;
    target_date: string | null;
    sport_tag: string | null;
  }) => Promise<void> | void;
  onToggleGoal?: (goal: TrainingGoal) => void;
  readOnly?: boolean;
  /** Renders above the journal; gets the opener for a new session with an element picked. */
  renderSuggestions?: (logSession: (element: string) => void) => React.ReactNode;
}

const progressColors = {
  excellent: 'bg-green-500',
  good: 'bg-blue-500',
  fair: 'bg-yellow-500',
  needs_work: 'bg-red-500',
};

export function EnhancedTrainingJournal({
  entries,
  goals = [],
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
  onCreateGoal,
  onToggleGoal,
  readOnly = false,
  renderSuggestions,
}: EnhancedTrainingJournalProps) {
  const [isAddingEntry, setIsAddingEntry] = useState(false);
  const [editingEntry, setEditingEntry] = useState<TrainingEntry | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<TrainingEntry | null>(null);
  const [newEntryElement, setNewEntryElement] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [isProgressOpen, setIsProgressOpen] = useState(false);
  const [isGoalsOpen, setIsGoalsOpen] = useState(false);

  const filteredEntries = entries
    .filter(
      entry =>
        entry.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        entry.content.toLowerCase().includes(searchTerm.toLowerCase())
    )
    .sort((a, b) => b.date.getTime() - a.date.getTime());

  const handleConfirmDelete = async () => {
    const entry = deletingEntry;
    if (!entry) return;
    try {
      await onDeleteEntry?.(entry.id);
    } catch {
      toast.error(`Couldn't delete "${entry.title}". Please try again.`);
    } finally {
      setDeletingEntry(null);
    }
  };

  const totalHours = entries.reduce((sum, entry) => sum + entry.duration, 0) / 60;
  const averageProgress =
    entries.length > 0
      ? (entries.filter(e => e.progress === 'excellent' || e.progress === 'good').length /
          entries.length) *
        100
      : 0;

  return (
    <div className="space-y-6">
      {!readOnly &&
        renderSuggestions?.(element => {
          setNewEntryElement(element);
          setIsAddingEntry(true);
        })}

      {/* Header and Stats */}
      <div className="flex flex-col lg:flex-row gap-6">
        <Card className="flex-1">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BookOpen className="h-5 w-5" />
              Training Journal
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <p className="text-2xl font-bold">{entries.length}</p>
                <p className="text-sm text-muted-foreground">Sessions</p>
              </div>
              <div>
                <p className="text-2xl font-bold">{totalHours.toFixed(1)}h</p>
                <p className="text-sm text-muted-foreground">Total Time</p>
              </div>
              <div>
                <p className="text-2xl font-bold">{averageProgress.toFixed(0)}%</p>
                <p className="text-sm text-muted-foreground">Success Rate</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:w-80">
          <CardHeader>
            <CardTitle className="text-lg">Quick Actions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {!readOnly && (
              <Button
                onClick={() => {
                  setNewEntryElement(null);
                  setIsAddingEntry(true);
                }}
                className="w-full min-h-11"
              >
                <Plus className="h-4 w-4 mr-2" />
                New Training Session
              </Button>
            )}
            <Button
              variant="outline"
              className="w-full min-h-11"
              onClick={() => setIsProgressOpen(true)}
            >
              <TrendingUp className="h-4 w-4 mr-2" />
              View Progress Report
            </Button>
            {!readOnly && (
              <Button
                variant="outline"
                className="w-full min-h-11"
                onClick={() => setIsGoalsOpen(true)}
              >
                <Award className="h-4 w-4 mr-2" />
                Set Training Goals
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <ListFilterBar
            searchValue={searchTerm}
            onSearchChange={setSearchTerm}
            searchPlaceholder="Search training sessions..."
            fields={[]}
          />
          <ListResultLine
            className="mt-3"
            shown={filteredEntries.length}
            total={entries.length}
            noun={['training session', 'training sessions']}
            filtered={searchTerm.trim() !== ''}
            onShowAll={() => setSearchTerm('')}
          />
        </CardContent>
      </Card>

      {/* Training Entries */}
      <AnimatePresence mode="wait">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="space-y-4"
        >
          {filteredEntries.map(entry => (
            <motion.div
              key={entry.id}
              layout
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <Card className="cursor-pointer hover:shadow-md transition-shadow">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <CardTitle className="text-lg mb-1">{entry.title}</CardTitle>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Calendar className="h-4 w-4" />
                        {entry.date.toLocaleDateString()}
                        <Clock className="h-4 w-4 ml-2" />
                        {entry.duration}min
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className={`w-3 h-3 rounded-full ${progressColors[entry.progress]}`} />
                    </div>
                  </div>
                </CardHeader>

                <CardContent>
                  <SafeHTML
                    html={entry.content}
                    config="richText"
                    className="prose prose-sm max-w-none mb-3 line-clamp-3"
                    fallback={<p className="text-gray-500 italic">No content available</p>}
                  />

                  {entry.skills.length > 0 && (
                    <div className="flex gap-1 flex-wrap mb-3">
                      {entry.skills.slice(0, 3).map(skill => (
                        <Badge key={skill} variant="outline" className="text-xs">
                          {skill}
                        </Badge>
                      ))}
                      {entry.skills.length > 3 && (
                        <Badge variant="outline" className="text-xs">
                          +{entry.skills.length - 3}
                        </Badge>
                      )}
                    </div>
                  )}

                  {detailTags(entry.details).length > 0 && (
                    <p className="text-sm text-muted-foreground">
                      {detailTags(entry.details).join(' · ')}
                    </p>
                  )}

                  {entry.photos.length > 0 && (
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Image className="h-3 w-3" />
                      {entry.photos.length} photo{entry.photos.length !== 1 ? 's' : ''}
                    </div>
                  )}

                  <div className="flex justify-between items-center mt-4">
                    <Badge variant="outline" className={progressColors[entry.progress]}>
                      {progressLabels[entry.progress]}
                    </Badge>
                    <div className="flex gap-1">
                      {!readOnly && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="min-h-11"
                          aria-label={`Edit ${entry.title}`}
                          onClick={() => setEditingEntry(entry)}
                        >
                          Edit
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="min-h-11 min-w-11 text-destructive hover:text-destructive"
                        aria-label={`Delete ${entry.title}`}
                        onClick={() => setDeletingEntry(entry)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          ))}
        </motion.div>
      </AnimatePresence>

      {filteredEntries.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <BookOpen className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold mb-2">No Training Sessions Found</h3>
            <p className="text-sm text-muted-foreground mb-4">
              {searchTerm
                ? 'Try adjusting your search'
                : readOnly
                  ? 'No training sessions recorded yet.'
                  : 'Start documenting your training journey!'}
            </p>
            {!readOnly && (
              <Button
                onClick={() => {
                  setNewEntryElement(null);
                  setIsAddingEntry(true);
                }}
                className="min-h-11"
              >
                <Plus className="h-4 w-4 mr-2" />
                Add First Session
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Delete Entry Confirmation */}
      <TrainingDeleteConfirmDialog
        entryTitle={deletingEntry?.title ?? null}
        onCancel={() => setDeletingEntry(null)}
        onConfirm={handleConfirmDelete}
      />

      {/* Add Entry Dialog */}
      {!readOnly && (
        <Dialog open={isAddingEntry} onOpenChange={setIsAddingEntry}>
          <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Add Training Session</DialogTitle>
            </DialogHeader>
            <TrainingEntryForm
              initialElement={newEntryElement}
              onSubmit={data => {
                onAddEntry?.(data);
                setIsAddingEntry(false);
              }}
              onCancel={() => setIsAddingEntry(false)}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Edit Entry Dialog */}
      {!readOnly && (
        <Dialog open={!!editingEntry} onOpenChange={() => setEditingEntry(null)}>
          <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Edit Training Session</DialogTitle>
            </DialogHeader>
            {editingEntry && (
              <TrainingEntryForm
                entry={editingEntry}
                onSubmit={data => {
                  onUpdateEntry?.(editingEntry.id, data);
                  setEditingEntry(null);
                }}
                onCancel={() => setEditingEntry(null)}
              />
            )}
          </DialogContent>
        </Dialog>
      )}

      <TrainingProgressReportDialog
        open={isProgressOpen}
        onOpenChange={setIsProgressOpen}
        entries={entries}
      />

      {!readOnly && (
        <TrainingGoalsDialog
          open={isGoalsOpen}
          onOpenChange={setIsGoalsOpen}
          goals={goals}
          onCreateGoal={goal => onCreateGoal?.(goal)}
          onToggleGoal={goal => onToggleGoal?.(goal)}
        />
      )}
    </div>
  );
}
