import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildStampPlugin } from '../../vite-plugins/buildStampPlugin';
import { buildTimestamp, formattedBuildDate, getBuildReference } from './appVersion';

describe('appVersion', () => {
  it("falls back to stable 'dev' when the page has no build stamp (vitest has none)", () => {
    // No index.html is built here, so we exercise the fallback path. A stable string is critical: if it changed per page load,
    // the prompt-once-per-version localStorage key would reset constantly.
    expect(buildTimestamp).toBe('dev');
  });

  it("renders 'Development' instead of an Invalid Date when on the dev fallback", () => {
    expect(formattedBuildDate).toBe('Development');
  });

  it('uses the squash-merge PR number as the build reference', () => {
    expect(getBuildReference('fix(myk9show): edit handlers per class entry (#580)', '')).toBe(
      '#580'
    );
  });

  it('uses the last PR number when the commit message references multiple PR-like values', () => {
    expect(getBuildReference('fix: resolve issue from (#400) context (#580)', '')).toBe('#580');
  });

  it('falls back to short SHA when no PR number is present', () => {
    expect(getBuildReference('chore: bump deps', 'abc1234def')).toBe('abc1234');
  });

  it('returns empty string when SHA is too short and no PR number is present', () => {
    expect(getBuildReference('chore: bump deps', 'abc')).toBe('');
  });
});

describe('appVersion with the build stamp', () => {
  afterEach(() => {
    document.head.querySelector('meta[name="myk9-build"]')?.remove();
    vi.resetModules();
  });

  it('reads back what the build writes into index.html (MYK9-3451)', async () => {
    const stamp = {
      time: '2026-12-23T18:00:00.000Z',
      sha: 'abc1234def',
      message: 'fix: rename "Update" button (#580)',
    };
    const hook = buildStampPlugin(stamp).transformIndexHtml as () => Array<{
      tag: string;
      attrs: Record<string, string>;
    }>;
    for (const { tag, attrs } of hook()) {
      const element = document.createElement(tag);
      for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
      document.head.appendChild(element);
    }

    vi.resetModules();
    const version = await import('./appVersion');

    expect(version.buildTimestamp).toBe(stamp.time);
    expect(version.buildCommitSha).toBe(stamp.sha);
    expect(version.buildCommitMessage).toBe(stamp.message);
    expect(version.buildReference).toBe('#580');
  });
});
