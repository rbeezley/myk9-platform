// The owner's queue shows one free-text note per request. The form's extra
// answers (registries, contact, first show date, message) go into it so the
// owner sees them next to the club's own numbers. The registries come from the
// club numbers entered; there is no separate Organization answer (MYK9-2546).

import { formatClubRegistryNumbers, type ClubRegistryNumbers } from '@/utils/clubRegistryNumbers';

export interface ClubOnboardingNoteFields {
  clubNumbers: ClubRegistryNumbers;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  firstShowDate: string;
  message: string;
}

export function buildClubOnboardingNote(fields: ClubOnboardingNoteFields): string {
  const registries = formatClubRegistryNumbers(fields.clubNumbers);
  const lines = [
    registries ? `Registries: ${registries}` : '',
    `Contact: ${fields.contactName.trim()} <${fields.contactEmail.trim()}>`,
    fields.contactPhone.trim() ? `Phone: ${fields.contactPhone.trim()}` : '',
    fields.firstShowDate ? `First show date: ${fields.firstShowDate}` : '',
    fields.message.trim() ? `Message: ${fields.message.trim()}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

interface AccountNameSources {
  /** The account profile's person row, once loaded. */
  profilePerson?: { first_name?: string | null; last_name?: string | null } | null | undefined;
  /** The sign-in provider's metadata: password sign-up, or Google / Apple. */
  metadata?: Record<string, unknown> | null | undefined;
  email?: string | null | undefined;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * The requester's name for the review note, taken from her account: the profile name first,
 * then the sign-in provider's, then her email (MYK9-2547: she no longer types it).
 */
export function accountContactName({ profilePerson, metadata, email }: AccountNameSources): string {
  // handle_new_user writes 'Unknown' / 'User' when the provider sent no first and last name
  // (Google and Apple send full_name): a placeholder is no name.
  const profileFirst = text(profilePerson?.first_name);
  const profileLast = text(profilePerson?.last_name);
  const fromProfile = [
    profileFirst === 'Unknown' ? '' : profileFirst,
    profileLast === 'User' ? '' : profileLast,
  ]
    .filter(Boolean)
    .join(' ');
  if (fromProfile) return fromProfile;
  const meta = metadata ?? {};
  const first = text(meta.firstName) || text(meta.first_name) || text(meta.given_name);
  const last = text(meta.lastName) || text(meta.last_name) || text(meta.family_name);
  const fromMeta = [first, last].filter(Boolean).join(' ');
  return fromMeta || text(meta.full_name) || text(meta.name) || text(email);
}
