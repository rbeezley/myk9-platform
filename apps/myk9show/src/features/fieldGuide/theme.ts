/**
 * The Field Guide colors the premium PDF, entry blank and entry-received screen share with the
 * public page (fieldGuideLanding.css). The email keeps its own copy: Deno cannot import this.
 */
import { clubTheme, type ClubTheme } from '@/features/_shared/landing/clubTheme';

export const PINE = '#23533a';
export const CREAM = '#fbf5e6';
export const RUST = '#ad4413';
export const INK = '#1d2a22';
export const TAN = '#d9c9a2';

/** The club's one accent color made readable on the park paper; pine when it has none. */
export function fieldGuideClubTheme(accentColor: string | null | undefined): ClubTheme {
  return clubTheme(accentColor, PINE, CREAM);
}
