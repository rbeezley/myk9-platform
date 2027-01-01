import { describe, expect, it } from 'vitest';
import { buildFinishList } from './finishList';
import { calculateResultsRowsLeft } from './fromResultsRows';
import { readHandlerClashes, type HandlerClashEntry } from './handlerClash';

// MYK9-2031: one handler on two or more live entries in the same class is a clash.
const e = (
  class_id: string | null,
  handler_id: string | null | undefined,
  extra: Partial<HandlerClashEntry> = {}
): HandlerClashEntry => ({ class_id, handler_id, entry_status: 'confirmed', ...extra });

describe('readHandlerClashes', () => {
  it('counts the dogs sharing a handler in one class, and names the class once', () => {
    expect(
      readHandlerClashes([
        e('c1', 'p1', { id: 'a' }),
        e('c1', 'p1', { id: 'b' }),
        e('c1', 'p2', { id: 'c' }),
      ])
    ).toEqual({ count: 2, classIds: ['c1'], entryIds: ['a', 'b'] });
  });

  // MYK9-3850: the Finish line says dogs, so a dog clashing in two classes counts once.
  it('counts each dog once across every class it clashes in', () => {
    const entry = (class_id: string, dog_id: string) =>
      e(class_id, 'p1', { id: `${class_id}-${dog_id}`, dog_id });
    expect(
      readHandlerClashes([
        entry('c1', 'daisy'),
        entry('c1', 'tucker'),
        entry('c2', 'daisy'),
        entry('c2', 'tucker'),
      ])
    ).toEqual({
      count: 2,
      classIds: ['c1', 'c2'],
      entryIds: ['c1-daisy', 'c1-tucker', 'c2-daisy', 'c2-tucker'],
    });
  });

  // MYK9-2704 finding 76: the owner's person id sits on both dogs, but the desk names two people.
  it('counts by the handler shown, not the person id', () => {
    const shown = (name: string, source = 'assigned-text') => ({
      handler_identity: { name, source },
    });
    expect(
      readHandlerClashes([
        e('c1', 'owner', { id: 'daisy', ...shown('Gina Jones') }),
        e('c1', 'owner', { id: 'tucker', ...shown('Hal Jones') }),
      ])
    ).toEqual({ count: 0, classIds: [], entryIds: [] });
    expect(
      readHandlerClashes([
        e('c1', null, { id: 'biscuit', ...shown('Ann Carter', 'owner') }),
        e('c1', 'p9', { id: 'pepper', ...shown(' ann  carter ') }),
      ])
    ).toEqual({ count: 2, classIds: ['c1'], entryIds: ['biscuit', 'pepper'] });
  });

  it('is no clash for the same handler across different classes', () => {
    expect(readHandlerClashes([e('c1', 'p1'), e('c2', 'p1')])).toEqual({
      count: 0,
      classIds: [],
      entryIds: [],
    });
  });

  it('ignores withdrawn, pulled, moved, deleted, pending and classless entries', () => {
    expect(
      readHandlerClashes([
        e('c1', 'p1'),
        e('c1', 'p1', { entry_status: 'withdrawn' }),
        e('c1', 'p1', { check_in_status: 'pulled' }),
        e('c1', 'p1', { entry_status: 'moved' }),
        e('c1', 'p1', { deleted_at: '2026-11-01T00:00:00Z' }),
        e(null, 'p1'),
        e(null, 'p1'),
        e('c1', 'p1', { entry_status: 'pending' }),
      ])
    ).toEqual({ count: 0, classIds: [], entryIds: [] });
  });

  it('clears once Change handler names someone else for one dog', () => {
    expect(readHandlerClashes([e('c1', 'p1'), e('c1', 'p2')])).toEqual({
      count: 0,
      classIds: [],
      entryIds: [],
    });
  });

  it('skips entries with no handler person instead of pairing them', () => {
    expect(readHandlerClashes([e('c1', null), e('c1', null)])).toEqual({
      count: 0,
      classIds: [],
      entryIds: [],
    });
  });

  it('is unknown, not zero, when a live entry does not carry handler_id', () => {
    expect(readHandlerClashes([e('c1', 'p1'), e('c1', undefined)])).toBeUndefined();
  });

  it('ignores a withdrawn entry that lacks handler_id', () => {
    expect(readHandlerClashes([e('c1', undefined, { entry_status: 'withdrawn' })])).toEqual({
      count: 0,
      classIds: [],
      entryIds: [],
    });
  });
});

describe('Finish the show: handler clash line', () => {
  const items = (handlerClashes: ReturnType<typeof readHandlerClashes>) =>
    buildFinishList(
      'show-1',
      calculateResultsRowsLeft([], [{ id: 't1', registry_id: 'AKC' }], {
        submissions: null,
        handlerClashes,
      })
    );

  it('words the line plainly, links to the classes, and comes before the submission line', () => {
    const list = items({ count: 2, classIds: ['c1', 'c2'] });
    const item = list.find(i => i.key === 'handler-clash');
    expect(item).toMatchObject({
      state: 'info',
      label:
        '2 dogs have the same handler as another dog in their class. Check who is handling each one.',
      href: '/shows/show-1/entries?class=c1%2Cc2',
    });
    expect(
      items({ count: 2, classIds: ['c1'], entryIds: ['e1', 'e2'] }).find(
        i => i.key === 'handler-clash'
      )?.href
    ).toBe('/shows/show-1/entries?class=c1&dogs=e1%2Ce2');
    expect(item?.label).not.toContain('—');
    const keys = list.map(i => i.key);
    expect(keys.indexOf('handler-clash')).toBeLessThan(
      keys.findIndex(key => key.includes('results-file') || key.includes('submi'))
    );
  });

  // MYK9-2733: a real shared handler is allowed, so the line never holds the show open.
  it('never holds the Finish list or the close step open when every other line is done', () => {
    const left = calculateResultsRowsLeft([], [{ id: 't1', registry_id: 'AKC' }], {
      submissions: [{ status: 'sent', organization: 'AKC', submitted_at: '2026-11-01T12:00:00Z' }],
      handlerClashes: { count: 2, classIds: ['c1'], entryIds: ['e1', 'e2'] },
    });
    const line = left.lines.find(l => l.key === 'handler-clash');
    expect(line).toMatchObject({ open: false, count: 2, entryIds: ['e1', 'e2'] });
    expect(line?.closeConcern).toBeUndefined();
    expect(left.concernItems.some(c => c.kind === 'handler-clash')).toBe(false);
    const list = buildFinishList('show-1', left);
    expect(list.find(i => i.key === 'handler-clash')?.state).toBe('info');
    expect(list.filter(i => i.state === 'open').map(i => i.key)).toEqual(['close']);
    expect(list.some(i => i.state === 'unknown')).toBe(false);
  });

  it('disappears at zero and when the caller does not look', () => {
    expect(items({ count: 0, classIds: [] }).some(i => i.key === 'handler-clash')).toBe(false);
    expect(items(undefined).some(i => i.key === 'handler-clash')).toBe(false);
  });
});
