import { getRegistry, getSport } from '@/features/registries';

/** Scent-work elements across the registries, for tagging what a session worked on. */
export const TRAINING_ELEMENTS: readonly string[] = [
  ...new Set(
    (['AKC', 'UKC', 'ASCA'] as const).flatMap(id =>
      getSport(getRegistry(id), 'scent-work').elements.map(element => element.label)
    )
  ),
  // ASCA's Champion class is a level, not something a handler practices on its own.
].filter(label => label !== 'Champion');

/** Stored in `sport_tag`. Only scent work is offered today; elements go in `goals`. */
export const TRAINING_SPORT = 'Scent Work';
