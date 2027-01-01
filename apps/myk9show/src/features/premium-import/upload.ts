/** MYK9-3040: send the PDF to `extract-premium` and put the answer in the draft. */
import { create } from 'zustand';
import { supabase } from '@/lib/supabase';
import { getTodayLocal } from '@/utils/dateLocal';
import { logger } from '@/services/LoggingService';
import { useTemplateStore } from '@/store/templateStore';
import { useUserStore } from '@/store/userStore';
import { useWizardStore } from '@/store/wizardStore';
import { hasWorkPastStart } from '@/store/wizardSteps';
import { parsePremiumExtraction } from '../../../../../supabase/functions/_shared/premiumImport.ts';
import { buildImport } from './buildImport';
import { applyImport } from './draft';

const MAX_PREMIUM_BYTES = 10 * 1024 * 1024;

interface UploadState {
  status: 'idle' | 'reading' | 'failed';
  fileName: string;
  code: string;
  /** The draft (`cloneGeneration`) the upload was started from. */
  generation: number;
}

/** Outside the draft and outside the card, so leaving the step does not drop a reading. */
export const usePremiumUpload = create<UploadState>(() => ({
  status: 'idle',
  fileName: '',
  code: '',
  generation: 0,
}));

/** The upload as the open draft sees it: one started for a replaced draft reads as idle. */
export function usePremiumStatus(): UploadState {
  const upload = usePremiumUpload();
  const generation = useWizardStore(state => state.cloneGeneration);
  if (upload.status === 'idle' || upload.generation === generation) return upload;
  return { ...upload, status: 'idle', code: '' };
}

let latest = 0;

export function cancelPremiumUpload(): void {
  latest += 1;
  usePremiumUpload.setState({ status: 'idle', code: '' });
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function errorCode(error: unknown): Promise<string> {
  const context = (error as { context?: unknown } | null)?.context;
  if (!(context instanceof Response)) return 'read_failed';
  const body = (await context
    .clone()
    .json()
    .catch(() => null)) as { code?: unknown } | null;
  return typeof body?.code === 'string' ? body.code : 'read_failed';
}

export async function uploadPremium(file: File, clubId: string, clubName: string): Promise<void> {
  const run = ++latest;
  const generation = useWizardStore.getState().cloneGeneration;
  const fail = (code: string) =>
    usePremiumUpload.setState({ status: 'failed', fileName: file.name, code, generation });

  if (file.size > MAX_PREMIUM_BYTES) return fail('file_too_large');
  usePremiumUpload.setState({ status: 'reading', fileName: file.name, code: '', generation });

  try {
    const { data, error } = await supabase.functions.invoke('extract-premium', {
      body: { club_id: clubId, pdf_base64: await toBase64(file) },
    });
    if (run !== latest) return;
    if (error) return fail(await errorCode(error));

    if (useUserStore.getState().people.length === 0) await useUserStore.getState().loadPeople();
    await useTemplateStore.getState().ensureTemplatesLoaded();
    const state = useWizardStore.getState();
    // Cancelled, reset or moved to another club while reading: the answer is for nobody.
    if (run !== latest || state.cloneGeneration !== generation || state.show.clubId !== clubId)
      return;
    // She pressed on past Basics while it was reading: leave what she has.
    if (hasWorkPastStart(state.completedSteps)) return;

    applyImport(
      buildImport(parsePremiumExtraction(data), {
        fileName: file.name,
        draft: state,
        clubName,
        people: useUserStore.getState().people,
        templates: useTemplateStore.getState().templates,
        today: getTodayLocal(),
      })
    );
  } catch (error) {
    logger.error('Premium import failed', 'wizard', {}, error as Error);
    if (run === latest) fail('read_failed');
  } finally {
    // Applied or dropped, the form must not stay paused.
    if (run === latest && usePremiumUpload.getState().status === 'reading') {
      usePremiumUpload.setState({ status: 'idle' });
    }
  }
}
