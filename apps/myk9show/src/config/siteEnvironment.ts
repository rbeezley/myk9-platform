/** True only in a build for the practice (development) site, dev.myk9show.com. */
export const isPracticeSite = (): boolean => import.meta.env.VITE_SITE_ENV === 'practice';
