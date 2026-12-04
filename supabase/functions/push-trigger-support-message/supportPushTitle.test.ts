// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { supportPushTitle } from './supportPushTitle';

describe('supportPushTitle', () => {
  it('prefixes "Show day: " for a show-day priority message to site admins', () => {
    expect(supportPushTitle('Pat Lee', true, false)).toBe('Show day: Support reply from Pat Lee');
  });

  it('keeps the owner reply title unchanged on a show-day priority ticket', () => {
    expect(supportPushTitle('Pat Lee', true, true)).toBe('Support reply from Pat Lee');
  });

  it('leaves an ordinary ticket unchanged', () => {
    expect(supportPushTitle('Pat Lee', false, false)).toBe('Support reply from Pat Lee');
  });
});
