import supabaseAdmin from "./supabaseAdmin";
import { getWatchProgress } from "./watchProgress";
import { LATE_PASSES_PER_SEASON, hasNewRules } from "./seasonRules";
import { Season } from "./types";

export interface LatePassStatus {
  latePassesLeft: number;
  canUseLatePass: boolean;
}

// A late pass lets someone who missed the deadline replace their automatic
// picks, as long as they haven't marked the episode as watched. One save per
// pass.
export async function getLatePassStatus(
  season: Season,
  gameId: string,
  userId: string,
  episodeId: string
): Promise<LatePassStatus> {
  if (!hasNewRules(season.number)) return { latePassesLeft: 0, canUseLatePass: false };
  const [passes, episode, chosen, watch] = await Promise.all([
    supabaseAdmin
      .from("late_passes")
      .select("episode_id")
      .eq("game_id", gameId)
      .eq("user_id", userId),
    supabaseAdmin.from("episodes").select("number, locked").eq("id", episodeId).single(),
    supabaseAdmin
      .from("picks")
      .select("id")
      .eq("game_id", gameId)
      .eq("user_id", userId)
      .eq("episode_id", episodeId)
      .eq("is_auto", false)
      .limit(1),
    getWatchProgress(userId),
  ]);
  const error = passes.error || episode.error || chosen.error;
  if (error || !watch.progress) throw new Error(error?.message ?? watch.error);

  const latePassesLeft = Math.max(0, LATE_PASSES_PER_SEASON - passes.data!.length);
  return {
    latePassesLeft,
    canUseLatePass:
      latePassesLeft > 0 &&
      episode.data!.locked &&
      chosen.data!.length === 0 &&
      !passes.data!.some((p) => p.episode_id === episodeId) &&
      episode.data!.number > watch.progress.watchedThrough,
  };
}
