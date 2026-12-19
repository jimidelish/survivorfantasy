import { BASE_MULTIPLIER_BUDGET, MAX_MULTIPLIER_PER_SURVIVOR } from "./types";

// The rules chosen in December 2026, pending the group's vote (/vote). Season 51 was played under
// the old ones (budget always 7, uncapped catch-up, one winner pick for the
// whole season, no automatic picks) and keeps them, so its scores never move.
export const NEW_RULES_FROM_SEASON = 52;

export function hasNewRules(seasonNumber: number): boolean {
  return seasonNumber >= NEW_RULES_FROM_SEASON;
}

export const LATE_PASSES_PER_SEASON = 2;

// A correct weekly winner pick is worth this many points per survivor left.
// The total is added in the finale by the weekly_winner_points view in
// sql/schema.sql, which has the same number in it.
export const WINNER_POINTS_PER_SURVIVOR = 2;

// Base budget, and the most catch-up can add (null = no limit).
export function getBudgetRules(
  seasonNumber: number,
  survivorsLeft: number,
  isFinale: boolean
): { base: number; maxBonus: number | null } {
  if (!hasNewRules(seasonNumber)) return { base: BASE_MULTIPLIER_BUDGET, maxBonus: null };
  if (isFinale) return { base: 4, maxBonus: 1 };
  if (survivorsLeft <= 7) return { base: 5, maxBonus: 2 };
  return { base: BASE_MULTIPLIER_BUDGET, maxBonus: null };
}

export interface PickAmount {
  survivor_id: string;
  multiplier: number;
}

// Picks for someone who missed the deadline: last week's picks again, with
// points on anyone who's gone going to random survivors. If the budget
// shrank, points come off their biggest picks first.
export function buildAutoPicks(
  lastPicks: PickAmount[],
  canKeep: Set<string>, // everyone still in, plus the host
  randomPool: string[], // everyone still in
  budget: number,
  random: () => number = Math.random
): PickAmount[] {
  const picks = new Map(
    lastPicks.filter((p) => canKeep.has(p.survivor_id)).map((p) => [p.survivor_id, p.multiplier])
  );
  let total = Array.from(picks.values()).reduce((a, b) => a + b, 0);

  for (; total > budget; total--) {
    const [id, amount] = Array.from(picks.entries()).sort((a, b) => b[1] - a[1])[0];
    if (amount === 1) picks.delete(id);
    else picks.set(id, amount - 1);
  }
  for (; total < budget; total++) {
    const open = randomPool.filter((id) => (picks.get(id) ?? 0) < MAX_MULTIPLIER_PER_SURVIVOR);
    if (open.length === 0) break;
    const id = open[Math.floor(random() * open.length)];
    picks.set(id, (picks.get(id) ?? 0) + 1);
  }
  return Array.from(picks.entries()).map(([survivor_id, multiplier]) => ({ survivor_id, multiplier }));
}
