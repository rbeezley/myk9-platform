import { useEffect, useRef } from 'react';

/**
 * Move focus to the step heading whenever the step changes. Without this the
 * wizard scrolls but focus stays put — and on the payment -> receipt swap the
 * focused Next button is unmounted entirely, dropping focus to <body> so a
 * keyboard user restarts from the top of the document. Focusing a heading
 * that names the step also announces where they now are.
 */
export function useFocusStepHeading(currentStep: number) {
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const hasMountedStep = useRef(false);
  useEffect(() => {
    if (!hasMountedStep.current) {
      // Don't steal focus on first render — the user has just navigated here.
      hasMountedStep.current = true;
      return;
    }
    stepHeadingRef.current?.focus({ preventScroll: true });
  }, [currentStep]);
  return stepHeadingRef;
}
