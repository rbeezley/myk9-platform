import {
  getPostgrestTVDisplayData,
  getPostgrestTVDisplayResults,
  type LoadJudgeNames,
} from './postgrest';
import type { TVCompletedClass, TVDisplayData } from '@/pages/TVDisplay/types';

export type {
  TVClass,
  TVCompletedClass,
  TVDisplayData,
  TVDogInfo,
  TVEntry,
  TVPlacement,
  TVShowInfo,
} from '@/pages/TVDisplay/types';

export async function getTVDisplayData(
  showId: string,
  trialId?: string,
  loadJudgeNames?: LoadJudgeNames
): Promise<TVDisplayData> {
  return getPostgrestTVDisplayData(showId, trialId, loadJudgeNames);
}

export async function getTVDisplayResults(
  showId: string,
  trialId?: string,
  loadJudgeNames?: LoadJudgeNames
): Promise<TVCompletedClass[]> {
  return getPostgrestTVDisplayResults(showId, trialId, loadJudgeNames);
}
