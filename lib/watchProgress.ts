import supabaseAdmin from "./supabaseAdmin";
import { getCurrentSeason } from "./currentSeason";
import { WatchProgress } from "./types";

type Result = { progress: WatchProgress; error?: undefined } | { progress?: undefined; error: string };

// How far a user has watched this season — the spoiler line for the whole
// app. They move it themselves, one episode at a time, with the "I've
// watched Episode N" button. Having made picks doesn't count: everyone picks
// before an episode airs, but not everyone watches it at the same time.
async function load(userId: string) {
  const season = await getCurrentSeason();
  if (!season) return { error: "No current season." } as const;

  const [episodes, saved] = await Promise.all([
    supabaseAdmin
      .from("episodes")
      .select("number, locked, events(id)")
      .eq("season_id", season.id)
      .order("number", { ascending: true })
      .limit(1, { referencedTable: "events" }),
    supabaseAdmin
      .from("watch_progress")
      .select("watched_through")
      .eq("user_id", userId)
      .eq("season_id", season.id)
      .maybeSingle(),
  ]);
  const error = episodes.error || saved.error;
  if (error) return { error: error.message } as const;

  const watchedThrough: number = saved.data?.watched_through ?? 0;
  const next = (episodes.data || []).find((ep) => ep.number > watchedThrough);
  // Aired = picks are locked, or something has been logged for it.
  const aired = !!next && (next.locked || next.events.length > 0);
  return {
    seasonId: season.id,
    numbers: (episodes.data || []).map((ep) => ep.number as number),
    progress: { watchedThrough, nextEpisode: aired ? (next.number as number) : null },
  };
}

export async function getWatchProgress(userId: string): Promise<Result> {
  const state = await load(userId);
  return state.progress ? { progress: state.progress } : { error: state.error };
}

// Marks the next aired episode as watched, or un-marks the latest one. A
// request for any other episode (e.g. from a stale tab) changes nothing and
// returns where the user really is.
export async function setWatched(
  userId: string,
  episodeNumber: number,
  watched: boolean
): Promise<Result> {
  const state = await load(userId);
  if (!state.progress) return { error: state.error };
  const { watchedThrough, nextEpisode } = state.progress;

  let target: number;
  if (watched && episodeNumber === nextEpisode) {
    target = episodeNumber;
  } else if (!watched && episodeNumber === watchedThrough && watchedThrough > 0) {
    target = Math.max(0, ...state.numbers.filter((n) => n < episodeNumber));
  } else {
    return { progress: state.progress };
  }

  const { error } = await supabaseAdmin.from("watch_progress").upsert(
    {
      user_id: userId,
      season_id: state.seasonId,
      watched_through: target,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,season_id" }
  );
  if (error) return { error: error.message };
  return getWatchProgress(userId);
}
