// Training Journal Types matching Supabase schema

export type TrainingAssessment = 'breakthrough' | 'solid' | 'needs_work' | 'regression';

/** One scent search, as the handler recorded it. Other sports will add their own fields. */
export interface TrainingDetails {
  /** 0 is a blank search. */
  hides?: number | undefined;
  found?: number | undefined;
  falseAlerts?: number | undefined;
  odor?: string | undefined;
  /** How long the hide sat before the search. */
  hideAge?: string | undefined;
  weather?: string | undefined;
  /** The handler did not know where the hides were. */
  blind?: boolean | undefined;
  distractions?: string[] | undefined;
  difficulty?: number | undefined;
}

export interface TrainingJournalEntry {
  id: string;
  dog_id: string;
  owner_id: string;
  title: string;
  content: string | null;
  date: string;
  duration_minutes: number | null;
  location: string | null;
  sport_tag: string | null;
  assessment: TrainingAssessment | null;
  linked_result_id: string | null;
  notes: string | null;
  goals: string[];
  details?: TrainingDetails | null;
  created_at: string;
  updated_at: string;
}

export interface TrainingGoal {
  id: string;
  dog_id: string;
  owner_id: string;
  title: string;
  target_date: string | null;
  sport_tag: string | null;
  notes: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export type MilestoneSource = 'manual' | 'auto';

export interface TrainingMilestone {
  id: string;
  dog_id: string;
  owner_id: string;
  title: string;
  description: string | null;
  date: string;
  source: MilestoneSource;
  linked_title_id: string | null;
  created_at: string;
  updated_at: string;
}

// Training statistics (computed client-side)
export interface TrainingStatistics {
  total_sessions: number;
  total_hours: number;
  sessions_this_month: number;
  average_duration_minutes: number;
  assessment_breakdown: Record<TrainingAssessment, number>;
  sport_tags: string[];
  streak_days: number;
}
