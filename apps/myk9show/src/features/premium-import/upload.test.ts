import { beforeEach, describe, expect, it } from 'vitest';

import { useWizardStore } from '@/store/wizardStore';
import { renderHook } from '@/test/utils/testUtils';
import { usePremiumStatus, usePremiumUpload } from './upload';

describe('usePremiumStatus', () => {
  beforeEach(() => {
    useWizardStore.getState().resetWizard();
    usePremiumUpload.setState({
      status: 'reading',
      fileName: 'premium.pdf',
      code: '',
      generation: useWizardStore.getState().cloneGeneration,
    });
  });

  it('is reading for the draft that started the upload', () => {
    const { result } = renderHook(() => usePremiumStatus());

    expect(result.current.status).toBe('reading');
  });

  it('is idle once that draft is replaced, so Add Classes is not paused', () => {
    useWizardStore.getState().resetWizard();

    const { result } = renderHook(() => usePremiumStatus());

    expect(result.current.status).toBe('idle');
  });
});
