import { GameStats } from "./types";

interface Input {
  episodes: { id: string; number: number }[]; // only ones the viewer has watched
  events: { episode_id: string; survivor_id: string; event_type_id: string; point_value: number }[];
  eventTypes: { id: string; category: string; subcategory: string; name: string }[];
  picks: { user_id: string; episode_id: string; survivor_id: string; multiplier: number }[];
  players: { id: string; name: string }[];
  survivors: { id: string; name: string; photo_url: string | null; is_host: boolean }[];
}

function addTo(map: Map<string, number>, key: string, amount: number) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

function largest<T>(items: T[], value: (item: T) => number): T | null {
  return items.reduce<T | null>((a, b) => (a === null || value(b) > value(a) ? b : a), null);
}

// Everything on the Stats page. Player numbers are weekly picks only: the
// winner-pick bonus lands in one episode and would swamp "best week".
export function buildGameStats(input: Input): GameStats {
  const { episodes, events, eventTypes, picks, players, survivors } = input;
  const numberOf = new Map(episodes.map((e) => [e.id, e.number]));
  const survivorOf = new Map(survivors.map((s) => [s.id, s]));
  const playerOf = new Map(players.map((p) => [p.id, p.name]));

  const scored = new Map<string, number>(); // "episode survivor" -> points
  const survivorTotal = new Map<string, number>();
  const eventCount = new Map<string, number>();
  const eventPoints = new Map<string, number>();
  for (const e of events) {
    addTo(scored, `${e.episode_id} ${e.survivor_id}`, e.point_value);
    addTo(survivorTotal, e.survivor_id, e.point_value);
    addTo(eventCount, e.event_type_id, 1);
    addTo(eventPoints, e.event_type_id, e.point_value);
  }

  const earning = picks.map((p) => ({
    ...p,
    points: (scored.get(`${p.episode_id} ${p.survivor_id}`) ?? 0) * p.multiplier,
  }));

  const weeks = new Map<string, number>(); // "episode player" -> points
  for (const p of earning) addTo(weeks, `${p.episode_id} ${p.user_id}`, p.points);
  // Ties share the win. An episode nobody scored in has no winner.
  const bestOfEpisode = new Map(
    episodes.map((e) => [
      e.id,
      Math.max(0, ...players.map((p) => weeks.get(`${e.id} ${p.id}`) ?? 0)),
    ])
  );

  const bestPick = largest(earning, (p) => p.points);
  const bestEpisode = largest(Array.from(scored.entries()), ([, points]) => points);
  const [bestEpisodeId, bestSurvivorId] = bestEpisode?.[0].split(" ") ?? [];

  return {
    watched_through: Math.max(0, ...episodes.map((e) => e.number)),
    best_pick: bestPick && {
      player: playerOf.get(bestPick.user_id) ?? "",
      survivor: survivorOf.get(bestPick.survivor_id)?.name ?? "",
      multiplier: bestPick.multiplier,
      points: bestPick.points,
      episode: numberOf.get(bestPick.episode_id)!,
    },
    best_survivor_episode: bestEpisode && {
      survivor: survivorOf.get(bestSurvivorId)?.name ?? "",
      points: bestEpisode[1],
      episode: numberOf.get(bestEpisodeId)!,
    },
    players: players
      .map((player) => {
        const mine = earning.filter((p) => p.user_id === player.id);
        const myWeeks = episodes
          .filter((e) => weeks.has(`${e.id} ${player.id}`))
          .map((e) => ({ id: e.id, episode: e.number, points: weeks.get(`${e.id} ${player.id}`)! }));
        const total = mine.reduce((sum, p) => sum + p.points, 0);
        const spent = mine.reduce((sum, p) => sum + p.multiplier, 0);
        const bySurvivor = new Map<string, number>();
        for (const p of mine) addTo(bySurvivor, p.survivor_id, p.multiplier);
        const favorite = largest(Array.from(bySurvivor.entries()), ([, n]) => n);
        return {
          id: player.id,
          name: player.name,
          average: myWeeks.length ? total / myWeeks.length : 0,
          best_week: largest(myWeeks, (w) => w.points),
          weeks_won: myWeeks.filter((w) => w.points > 0 && w.points === bestOfEpisode.get(w.id))
            .length,
          per_point: spent ? total / spent : 0,
          favorite: favorite && {
            survivor: survivorOf.get(favorite[0])?.name ?? "",
            spent: favorite[1],
          },
        };
      })
      .filter((p) => p.best_week !== null)
      .sort((a, b) => b.average - a.average),
    survivors: survivors.map((s) => {
      const theirs = earning.filter((p) => p.survivor_id === s.id);
      return {
        ...s,
        picked: theirs.length,
        spent: theirs.reduce((sum, p) => sum + p.multiplier, 0),
        earned: theirs.reduce((sum, p) => sum + p.points, 0),
        scored: survivorTotal.get(s.id) ?? 0,
      };
    }),
    events: eventTypes
      .filter((t) => eventCount.has(t.id))
      .map((t) => ({
        ...t,
        count: eventCount.get(t.id)!,
        points: eventPoints.get(t.id)!,
      })),
  };
}
