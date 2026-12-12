import type { ClipDefinition } from '../clipRecorder';
import { approveEntriesClip } from './approveEntries';
import { setUpShowClip } from './setUpShow';
import { showDayClip } from './showDay';

/** Every clip, in the order the guide teaches them. Add a clip here and it is recorded and checked. */
export const CLIPS: ClipDefinition<string>[] = [
  setUpShowClip as ClipDefinition<string>,
  approveEntriesClip as ClipDefinition<string>,
  showDayClip as ClipDefinition<string>,
];
