import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EditPanelFooter } from '../EditPanelFooter';

const noop = vi.fn();

describe('EditPanelFooter on a phone (MYK9-3720)', () => {
  it('lets each action take its label’s width and wrap, so no label spills out', () => {
    render(
      <EditPanelFooter
        errors={[]}
        onOpenDelete={noop}
        controlsBlocked={false}
        cancelDisabled={false}
        hasChanges
        enableAutoSave={false}
        cancelLabel="Cancel"
        onCancel={noop}
        saveVariant="default"
        saveLabel="Add Dog"
        saveDisabled={false}
        saving={false}
        onSave={noop}
        nextTab={{ label: 'Optional details' }}
        onNext={noop}
        stepBlockedMessage={null}
      />
    );

    for (const name of [/cancel/i, /next: optional details/i]) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveClass('flex-auto', 'whitespace-normal', 'h-auto', 'min-h-11');
      for (const stale of ['min-w-0', 'whitespace-nowrap', 'h-11']) {
        expect(button).not.toHaveClass(stale);
      }
    }
  });
});
