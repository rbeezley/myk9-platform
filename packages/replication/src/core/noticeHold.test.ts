import { describe, expect, it, vi } from 'vitest';
import { createNoticeHold } from './noticeHold';

describe('createNoticeHold', () => {
  it('sends once, when the last of overlapping holds lets go', async () => {
    const send = vi.fn();
    const notice = createNoticeHold(send);
    const first = notice.hold();
    const second = notice.hold();
    await notice.notify();
    first();
    first(); // A second release of the same hold does nothing.
    expect(send).not.toHaveBeenCalled();

    second();
    expect(send).toHaveBeenCalledTimes(1);
    await notice.notify();
    expect(send).toHaveBeenCalledTimes(2);
  });
});
