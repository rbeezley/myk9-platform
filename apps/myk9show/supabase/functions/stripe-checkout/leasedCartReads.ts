/**
 * MYK9-3892: the reads the checkout gates need under the cart lease, sent together.
 *
 * The gates (waivers, platform fee, show and entry window, club payouts, class
 * availability) each decide from their own read alone, so the reads can run at
 * once while the gates still judge their answers one after another, in the same
 * order as before. A read whose gate is never reached (an earlier gate refused)
 * only read. The club account read waits for the show, whose club it names.
 */

export interface ReadAnswer {
  error: unknown;
}

export interface LeasedCartReadStarters<W, F, S extends ReadAnswer & { data: unknown }, C, A> {
  waivers: () => PromiseLike<W>;
  feeRow: () => PromiseLike<F>;
  show: () => PromiseLike<S>;
  /** The club's payment account; asked only when the show was read and names a club. */
  clubAccount: (clubId: string) => PromiseLike<C>;
  /** Null when the cart has no new line, so there is no class to check. */
  classAvailability: (() => PromiseLike<A>) | null;
}

export interface LeasedCartReads<W, F, S, C, A> {
  waivers: Promise<W>;
  feeRow: Promise<F>;
  show: Promise<S>;
  /** `{ data: null, error: null }` when the show names no club, as the gate expects. */
  clubAccount: Promise<C | { data: null; error: null }>;
  classAvailability: Promise<A> | null;
}

export function startLeasedCartReads<
  W extends ReadAnswer,
  F extends ReadAnswer,
  S extends ReadAnswer & { data: unknown },
  C extends ReadAnswer,
  A extends ReadAnswer,
>(start: LeasedCartReadStarters<W, F, S, C, A>): LeasedCartReads<W, F, S, C, A> {
  const show = settled(start.show());
  return {
    waivers: settled(start.waivers()),
    feeRow: settled(start.feeRow()),
    show,
    clubAccount: show.then<C | { data: null; error: null }>(({ data }) => {
      const clubId = (data as { club_id?: string | null } | null)?.club_id;
      return clubId ? settled(start.clubAccount(clubId)) : { data: null, error: null };
    }),
    classAvailability: start.classAvailability ? settled(start.classAvailability()) : null,
  };
}

/**
 * Started now, judged later or never: a read that throws becomes an `error`
 * answer, so it fails its own gate closed and can never reject unobserved.
 */
export function settled<T extends ReadAnswer>(read: PromiseLike<T>): Promise<T> {
  return Promise.resolve(read).then(
    answer => answer,
    (error: unknown) => ({ data: null, error }) as unknown as T
  );
}
