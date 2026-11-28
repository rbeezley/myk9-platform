import { useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthContext } from '@/hooks/useAuthContext';
import { productVersion, buildReference } from '@/config/appVersion';
import { UserRole } from '@/types/auth-types';
import { buildDiagnosticBundle } from '../support/supportDiagnostics';
import { supportTicketKeys } from '../support/useSupportTickets';
import {
  EMPTY_MOCK_SHOW_PROGRESS,
  EMPTY_TASK_MINUTES,
  loadMockShowProgress,
  saveMockStepTick,
  saveMockTaskMinutes,
  type MockShowProgress,
  type MinutesField,
} from './mockShowProgress';
import {
  listMyMockTestTickets,
  mockMarkFor,
  saveMockNote,
  type MockNoteTarget,
} from './mockShowTickets';

const progressKey = (userId: string | undefined) => ['mock-show-progress', userId ?? null] as const;

/** What one save changes: a step tick, or ONE of a task's two minutes. */
export type MockProgressChange =
  | { kind: 'step'; stepId: string; ticked: boolean }
  | { kind: 'minutes'; number: number; field: MinutesField; value: number | null };

function applyChange(progress: MockShowProgress, change: MockProgressChange): MockShowProgress {
  if (change.kind === 'step') {
    return { ...progress, steps: { ...progress.steps, [change.stepId]: change.ticked } };
  }
  const current = progress.minutes[change.number] ?? EMPTY_TASK_MINUTES;
  return {
    ...progress,
    minutes: { ...progress.minutes, [change.number]: { ...current, [change.field]: change.value } },
  };
}

/** The change that puts back what `progress` holds for the key `change` touches. */
function restoreOf(progress: MockShowProgress, change: MockProgressChange): MockProgressChange {
  if (change.kind === 'step') {
    return { kind: 'step', stepId: change.stepId, ticked: progress.steps[change.stepId] === true };
  }
  const current = progress.minutes[change.number] ?? EMPTY_TASK_MINUTES;
  return { ...change, value: current[change.field] };
}

const changeKey = (change: MockProgressChange) =>
  change.kind === 'step' ? `step:${change.stepId}` : `${change.field}:${change.number}`;

/** What is known about one key while saves of it are in flight. */
interface KeyState {
  /** The last value known to be saved, or the value before the first save started. */
  baseline: MockProgressChange;
  baselineSeq: number;
  latest: number;
}

export const MOCK_SAVE_FAILED = {
  step: 'That tick was not saved, so it is not ticked. You may be offline. Check your connection and tick it again.',
  minutes:
    'Those minutes were not saved. You may be offline. Check your connection and type them again.',
} as const;

export function useMockShowProgress() {
  const { user } = useAuthContext();
  const userId = user?.id;
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: progressKey(userId),
    enabled: !!userId,
    queryFn: () => loadMockShowProgress(userId!),
  });

  const keys = useRef(new Map<string, KeyState>());
  const counter = useRef(0);

  const mutation = useMutation({
    // 'always': offline, the default would park the save as pending and the tick would
    // stay shown as saved. Failing at once lets onError undo it and say so.
    networkMode: 'always',
    mutationFn: (change: MockProgressChange) =>
      change.kind === 'step'
        ? saveMockStepTick(userId!, change.stepId, change.ticked)
        : saveMockTaskMinutes(userId!, change.number, change.field, change.value),
    onMutate: async change => {
      await queryClient.cancelQueries({ queryKey: progressKey(userId) });
      const before =
        queryClient.getQueryData<MockShowProgress>(progressKey(userId)) ?? EMPTY_MOCK_SHOW_PROGRESS;
      queryClient.setQueryData<MockShowProgress>(progressKey(userId), applyChange(before, change));
      // A per-key sequence: with two saves of one key in flight, only the newest may undo,
      // and it undoes to the last saved value, not to the first save's optimistic one.
      const key = changeKey(change);
      const seq = ++counter.current;
      const state = keys.current.get(key);
      if (state) state.latest = seq;
      else
        keys.current.set(key, { baseline: restoreOf(before, change), baselineSeq: 0, latest: seq });
      return { key, seq };
    },
    onSuccess: (_data, change, context) => {
      const state = context && keys.current.get(context.key);
      if (state && context.seq > state.baselineSeq) {
        state.baseline = change;
        state.baselineSeq = context.seq;
      }
    },
    onError: (_error, change, context) => {
      const state = context && keys.current.get(context.key);
      if (state && state.latest === context.seq) {
        const current =
          queryClient.getQueryData<MockShowProgress>(progressKey(userId)) ??
          EMPTY_MOCK_SHOW_PROGRESS;
        queryClient.setQueryData(progressKey(userId), applyChange(current, state.baseline));
      }
      toast.error(MOCK_SAVE_FAILED[change.kind === 'step' ? 'step' : 'minutes']);
    },
  });

  const progress = query.data ?? EMPTY_MOCK_SHOW_PROGRESS;
  return { query, mutation, progress };
}

/** The tester's own support tickets (RLS limits the read to her own). */
export function useMyMockTestTickets() {
  const { user } = useAuthContext();
  return useQuery({
    queryKey: [...supportTicketKeys.all, 'mock-test', user?.id ?? null] as const,
    enabled: !!user,
    queryFn: () => listMyMockTestTickets(user!.id),
  });
}

export function useSaveMockNote() {
  const { user, userWithRoles } = useAuthContext();
  const location = useLocation();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (vars: { target: MockNoteTarget; body: string }) => {
      if (!user) throw new Error('Sign in before sending a note.');
      return saveMockNote({
        ownerId: user.id,
        target: vars.target,
        body: vars.body,
        diagnostics: buildDiagnosticBundle({
          userId: user.id,
          databaseUserId: userWithRoles?.databaseUserId ?? null,
          role: userWithRoles?.roles[0] ?? UserRole.EXHIBITOR,
          route: `${location.pathname}${location.search}`,
          appVersion: buildReference ? `${productVersion} (${buildReference})` : productVersion,
          online: typeof navigator === 'undefined' ? null : navigator.onLine,
          mockTest: mockMarkFor(vars.target),
        }),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: supportTicketKeys.all });
    },
  });
}
