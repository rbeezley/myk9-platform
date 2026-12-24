/** A few names, then how many more: a kennel's worth would push the schedule off the screen. */
export function shortDogNames(names: readonly string[], limit = 3): string[] {
  return names.length > limit ? [...names.slice(0, limit), `+${names.length - limit}`] : [...names];
}
