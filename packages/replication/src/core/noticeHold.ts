/**
 * Holds a "something changed" notice while a bulk write runs, then sends it once (MYK9-3727).
 * Every notice makes its listeners read whole stores again, so sorting a 63-dog class offline
 * cost 62 rounds of that, each one reading the whole unsent queue.
 */
export interface NoticeHold {
  /** Send now, or remember that one is owed while held. */
  notify: () => Promise<void>;
  /** Start holding; call the returned function to let go. Holds may overlap. */
  hold: () => () => void;
}

export function createNoticeHold(
  send: () => Promise<void> | void,
  onSendError: (error: unknown) => void = () => {}
): NoticeHold {
  let holds = 0;
  let owed = false;
  return {
    notify: async () => {
      if (holds > 0) {
        owed = true;
        return;
      }
      await send();
    },
    hold: () => {
      holds += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        holds -= 1;
        if (holds > 0 || !owed) return;
        owed = false;
        void Promise.resolve(send()).catch(onSendError);
      };
    },
  };
}
