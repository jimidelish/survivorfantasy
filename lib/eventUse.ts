interface Row {
  id: string;
  split_from: string | null;
  events: unknown; // [{ count }] from a PostgREST "events(count)" select
}

// How many times each event type was logged. One that was split off another
// (event_types.split_from) also gets the original's count, since nobody knows
// which half those were. Needs the retired originals in `types` too.
export function countUses(types: Row[]): Map<string, number> {
  const own = new Map(
    types.map((t) => [t.id, (t.events as { count: number }[])[0]?.count ?? 0] as const)
  );
  return new Map(
    types.map((t) => [
      t.id,
      (own.get(t.id) ?? 0) + (t.split_from ? own.get(t.split_from) ?? 0 : 0),
    ])
  );
}
