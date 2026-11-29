export interface MockShowStep {
  /** Stable id such as "1.3" (or "0.2" for "Asking for your club"). Its tick is saved under this id. */
  id: string;
  /** What to do. */
  text: string;
  /** The "You should see" line, without those three words. Some steps have none. */
  shouldSee?: string;
}

export interface MockShowTask {
  number: number;
  /** The task's name, without its number. */
  name: string;
  steps: readonly MockShowStep[];
}

export interface MockShowStage {
  /** For example "Stage 1: Set up the show, at home (tasks 1 to 7)". */
  title: string;
  intro: string;
  tasks: readonly MockShowTask[];
}
