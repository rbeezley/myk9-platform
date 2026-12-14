import type { Page } from '@playwright/test';
import { WIZARD_STEP, type WizardStepIndex } from '@/store/wizardSteps';

export { WIZARD_STEP };

/**
 * Open a step of the Add Show wizard straight in the dev server's store, with the steps before
 * it marked finished. The wizard is a client-side draft, so this writes nothing; it lets a spec
 * reach a field on Entries or Officials (MYK9-3047) without filling a complete Basics first.
 */
export async function openWizardStep(page: Page, step: WizardStepIndex): Promise<void> {
  await page.evaluate(async target => {
    const mod = await import(/* @vite-ignore */ '/src/store/wizardStore.ts');
    mod.useWizardStore.setState({
      currentStep: target,
      completedSteps: Array.from({ length: target }, (_, s) => s),
    });
  }, step);
}
