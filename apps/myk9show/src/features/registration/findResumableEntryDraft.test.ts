import { beforeEach, describe, expect, it } from 'vitest';
import { discardEntryDraft, findResumableEntryDraft } from './findResumableEntryDraft';
import { draftKey, draftMetadataKey } from '@/hooks/draftStorageKeys';

const PREFIX = 'registration-draft';

function saveDraft(opts: {
  showId: string;
  userId: string;
  id: string;
  timestamp: number;
  dogs: string[];
  step?: string;
}) {
  const metadata = {
    id: opts.id,
    showId: opts.showId,
    userId: opts.userId,
    timestamp: opts.timestamp,
    stepCompleted: opts.step ?? 'class-selection',
    title: 'Draft',
    preview: `${opts.dogs.length} dog`,
  };
  localStorage.setItem(
    draftKey(PREFIX, opts.showId, opts.userId, opts.id),
    JSON.stringify({
      metadata,
      data: {
        selectedDogs: opts.dogs,
        _workflowState: { currentStep: opts.step ?? 'class-selection' },
      },
    })
  );
  const metaKey = draftMetadataKey(PREFIX, opts.showId, opts.userId);
  const list = JSON.parse(localStorage.getItem(metaKey) ?? '[]');
  localStorage.setItem(metaKey, JSON.stringify([...list, metadata]));
}

describe('findResumableEntryDraft (MYK9-3176)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns null with nothing saved', () => {
    expect(findResumableEntryDraft('u1')).toBeNull();
  });

  it('returns the newest started draft across shows', () => {
    saveDraft({ showId: 's-1', userId: 'u1', id: 'a', timestamp: 100, dogs: ['d1'] });
    saveDraft({ showId: 's-2', userId: 'u1', id: 'b', timestamp: 200, dogs: ['d1'] });
    expect(findResumableEntryDraft('u1')?.showId).toBe('s-2');
  });

  it('ignores another user, empty drafts and submitted entries', () => {
    saveDraft({ showId: 's-1', userId: 'u2', id: 'a', timestamp: 100, dogs: ['d1'] });
    saveDraft({ showId: 's-2', userId: 'u1', id: 'b', timestamp: 200, dogs: [] });
    saveDraft({
      showId: 's-3',
      userId: 'u1',
      id: 'c',
      timestamp: 300,
      dogs: ['d1'],
      step: 'confirmation',
    });
    expect(findResumableEntryDraft('u1')).toBeNull();
  });

  it('skips a malformed entry list and still finds other shows (MYK9-3176)', () => {
    localStorage.setItem(draftMetadataKey(PREFIX, 's-bad', 'u1'), '{"oops":true}');
    saveDraft({ showId: 's-1', userId: 'u1', id: 'a', timestamp: 100, dogs: ['d1'] });
    expect(findResumableEntryDraft('u1')?.showId).toBe('s-1');
  });

  it('discard removes every draft the show kept, not just the newest (MYK9-3176)', () => {
    saveDraft({ showId: 's-1', userId: 'u1', id: 'a', timestamp: 100, dogs: ['d1'] });
    saveDraft({ showId: 's-1', userId: 'u1', id: 'b', timestamp: 200, dogs: ['d1'] });
    saveDraft({ showId: 's-2', userId: 'u1', id: 'c', timestamp: 50, dogs: ['d1'] });
    const newest = findResumableEntryDraft('u1');
    expect(newest?.id).toBe('b');
    discardEntryDraft(newest!);
    expect(localStorage.getItem(draftKey(PREFIX, 's-1', 'u1', 'a'))).toBeNull();
    expect(localStorage.getItem(draftMetadataKey(PREFIX, 's-1', 'u1'))).toBeNull();
    // The other show's saved entry is untouched and is what the cart offers next.
    expect(findResumableEntryDraft('u1')?.showId).toBe('s-2');
  });
});
