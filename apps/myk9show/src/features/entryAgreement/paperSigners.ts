/** MYK9-3832: whose signed form staff hold, per entered dog: its owner on file here. */
export function paperSigners(
  dogs: readonly { id: string; ownerId?: string | null | undefined }[],
  enteredDogIds: readonly string[]
): Record<string, string> {
  return Object.fromEntries(
    dogs.flatMap(dog =>
      dog.ownerId && enteredDogIds.includes(dog.id) ? [[dog.id, dog.ownerId] as const] : []
    )
  );
}
