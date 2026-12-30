/**
 * Supabase sign-up requires a password, but nobody may use one typed before the email
 * address was proven (MYK9-3770). This one is never shown or kept; the database clears it
 * on confirmation. The prefix satisfies character-class rules; the whole stays under
 * bcrypt's 72-byte limit.
 */
export const throwawayPassword = (): string => `Aa1!${crypto.randomUUID()}`;
