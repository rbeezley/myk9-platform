/**
 * MYK9-3244: where the trials and classes passes meet for the class bundle. Two passes that
 * arrive within `BARRIER_MS` under the same key share one `run`; a pass whose partner does not
 * come, or whose run fails, answers null. A cancelled pass answers null at once.
 *
 * No imports, so the load harness's virtual readers meet through this same code
 * (`test/load/loadVirtualUserClassBundle.ts`) instead of a restatement of it.
 */
export type ClassBundleSide = 'trials' | 'classes';
type Side = ClassBundleSide;
export const BARRIER_MS = 1_500;

interface Meeting<A, R> {
  key: string;
  args: Partial<Record<Side, A>>;
  resolvers: Partial<Record<Side, (result: R | null) => void>>;
  timer: ReturnType<typeof setTimeout>;
}

export function createRendezvous<A, R>(
  run: (args: Record<Side, A>) => Promise<Record<Side, R> | null>
) {
  let open: Meeting<A, R> | null = null;
  const release = (meeting: Meeting<A, R>) => {
    clearTimeout(meeting.timer);
    if (open === meeting) open = null;
    for (const resolve of Object.values(meeting.resolvers)) resolve?.(null);
  };
  return (key: string, side: Side, arg: A, signal?: AbortSignal): Promise<R | null> =>
    new Promise(resolve => {
      if (signal?.aborted) return resolve(null);
      // A cancelled pass answers null at once (its read then aborts like every other read) and never
      // takes the bundle's answer later; its partner keeps the meeting it is already in. A pass
      // still waiting alone closes the meeting it opened.
      signal?.addEventListener(
        'abort',
        () => {
          if (open?.resolvers[side] === resolve && Object.keys(open.resolvers).length === 1) {
            clearTimeout(open.timer);
            open = null;
          }
          resolve(null);
        },
        { once: true }
      );
      const meeting = open;
      if (meeting && meeting.key === key && !meeting.resolvers[side]) {
        clearTimeout(meeting.timer);
        open = null;
        meeting.args[side] = arg;
        meeting.resolvers[side] = resolve;
        run(meeting.args as Record<Side, A>).then(
          result => {
            meeting.resolvers.trials?.(result ? result.trials : null);
            meeting.resolvers.classes?.(result ? result.classes : null);
          },
          () => {
            meeting.resolvers.trials?.(null);
            meeting.resolvers.classes?.(null);
          }
        );
        return;
      }
      if (meeting) release(meeting);
      const next: Meeting<A, R> = {
        key,
        args: { [side]: arg },
        resolvers: { [side]: resolve },
        timer: setTimeout(() => release(next), BARRIER_MS),
      };
      open = next;
    });
}
