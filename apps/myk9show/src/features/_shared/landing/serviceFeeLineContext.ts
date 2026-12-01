import { createContext } from 'react';

/**
 * MYK9-2646: whether the landing's one quiet service-fee line may show. ShowPublicLanding
 * decides (online entry possible, live rate read and above zero, card payments not paused) and
 * every landing style's fees section reads it, so the rule lives in one place. Defaults to
 * false: a landing rendered outside ShowPublicLanding (a preview, a test) claims no fee.
 */
export const ServiceFeeLineContext = createContext(false);
