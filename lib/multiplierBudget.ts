import supabaseAdmin from "@/lib/supabaseAdmin";
import { BEHIND_LEADER_BONUS_THRESHOLD } from "@/lib/types";
import { getBudgetRules } from "@/lib/seasonRules";

export interface MultiplierBudget {
  base: number;
  bonus: number;
  budget: number;
  leaderPoints: number;
  userPoints: number;
  previousEpisodeNumber: number | null;
}

// Budget = the base for this point in the season, +1 for every full 100
// points this user trailed the point leader of their game as of the previous
// episode, up to a cap late in the season (lib/seasonRules.ts). Standings
// here are the ones Scores and Home show. The first episode of a season has
// no bonus, since there's nothing to compare yet.
export async function computeMultiplierBudget(
  gameId: string,
  userId: string,
  episodeId: string
): Promise<MultiplierBudget> {
  const [{ data: episode, error }, { data: left, error: leftError }] = await Promise.all([
    supabaseAdmin
      .from("episodes")
      .select("id, season_id, number, is_finale, seasons!inner(number)")
      .eq("id", episodeId)
      .single(),
    supabaseAdmin
      .from("episode_survivors_left")
      .select("survivors_left")
      .eq("episode_id", episodeId)
      .single(),
  ]);
  if (error || leftError) {
    throw new Error(`Couldn't work out the budget: ${(error ?? leftError)!.message}`);
  }
  const { base, maxBonus } = getBudgetRules(
    (episode.seasons as unknown as { number: number }).number,
    left.survivors_left,
    episode.is_finale
  );

  const { data: priorEpisodes, error: priorError } = await supabaseAdmin
    .from("episodes")
    .select("id, number")
    .eq("season_id", episode.season_id)
    .lt("number", episode.number)
    .order("number", { ascending: false });
  if (priorError) throw new Error(`Couldn't work out the budget: ${priorError.message}`);
  if (priorEpisodes.length === 0) {
    return { base, bonus: 0, budget: base, leaderPoints: 0, userPoints: 0, previousEpisodeNumber: null };
  }

  const [members, points] = await Promise.all([
    supabaseAdmin.from("game_members").select("user_id").eq("game_id", gameId).is("left_at", null),
    supabaseAdmin
      .from("user_episode_points_with_winner_pick")
      .select("user_id, points")
      .eq("game_id", gameId)
      .in("episode_id", priorEpisodes.map((e) => e.id)),
  ]);
  const pointsError = members.error || points.error;
  if (pointsError) throw new Error(`Couldn't work out the budget: ${pointsError.message}`);

  const totals = new Map<string, number>();
  for (const m of members.data || []) totals.set(m.user_id, 0);
  for (const row of points.data || []) {
    if (!totals.has(row.user_id)) continue; // left the game
    totals.set(row.user_id, (totals.get(row.user_id) || 0) + (row.points || 0));
  }

  const leaderPoints = Math.max(0, ...Array.from(totals.values()));
  const userPoints = totals.get(userId) || 0;
  const behind = Math.max(0, leaderPoints - userPoints);
  const bonus = Math.min(Math.floor(behind / BEHIND_LEADER_BONUS_THRESHOLD), maxBonus ?? Infinity);

  return {
    base,
    bonus,
    budget: base + bonus,
    leaderPoints,
    userPoints,
    previousEpisodeNumber: priorEpisodes[0].number,
  };
}
