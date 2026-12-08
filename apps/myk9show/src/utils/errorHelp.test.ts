import { describe, expect, it, vi } from 'vitest';
import { guideAnchors } from '@/test/utils/guideAnchors';
import { helpSectionUrl } from '@/lib/help';
import { ERROR_CODE_MESSAGES } from '@/utils/errorMessages';
import { ERROR_HELP, ERROR_HELP_LABEL, errorHelpAction, errorHelpUrl } from './errorHelp';

describe('ERROR_HELP', () => {
  it.each(Object.entries(ERROR_HELP))(
    '%s links to an anchor that exists in its guide',
    (_code, section) => {
      expect(guideAnchors(section.guide)).toContain(section.anchor);
    }
  );

  it('only lists errors the app words in plain language', () => {
    for (const code of Object.keys(ERROR_HELP)) expect(ERROR_CODE_MESSAGES).toHaveProperty(code);
  });
});

describe('errorHelpUrl', () => {
  it('links a mapped error to its guide section', () => {
    expect(errorHelpUrl({ code: 'MK002' })).toBe(helpSectionUrl(ERROR_HELP.MK002));
  });

  it('finds the code on the cause of a translated error', () => {
    const translated = new Error('This dog has paid or scored entries.', {
      cause: { code: 'MK002' },
    });
    expect(errorHelpUrl(translated)).toBe(helpSectionUrl(ERROR_HELP.MK002));
  });

  it('shows nothing for an error with no answer or no code', () => {
    expect(errorHelpUrl({ code: '23505' })).toBeUndefined();
    expect(errorHelpUrl(new Error('boom'))).toBeUndefined();
    expect(errorHelpUrl(null)).toBeUndefined();
  });
});

describe('errorHelpAction', () => {
  it('opens the answer in a new tab without breaking the app offline', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const action = errorHelpAction({ code: '08006' });
    expect(action?.label).toBe(ERROR_HELP_LABEL);
    action?.onClick();
    expect(open).toHaveBeenCalledWith(
      helpSectionUrl(ERROR_HELP['08006']),
      '_blank',
      'noopener,noreferrer'
    );
    open.mockRestore();
  });

  it('is undefined when the error has no answer', () => {
    expect(errorHelpAction({ code: '23505' })).toBeUndefined();
  });
});
