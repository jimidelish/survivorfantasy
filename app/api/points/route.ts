import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { getCurrentSeason } from "@/lib/currentSeason";
import { ELIMINATED, ELIMINATION_EVENT_NAMES } from "@/lib/eventTriggers";
import { getGamePlayers, requireGame } from "@/lib/games";

// GET /api/points?by=user      -> each player in the viewer's game, per episode
// GET /api/points?by=survivor  -> each survivor's points, broken down per episode
// Both scoped to the current season. Shape:
// { episodes: [{id, number, title}], series: [{ id, name, points: { [episodeId]: number } }] }
// by=user also accepts with_winner_pick=false to read the bonus-free
// baseline (user_episode_points) instead of the default
// user_episode_points_with_winner_pick — used by the Scores page toggle so
// players can compare standings with and without the winner-pick bonus.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const by = req.nextUrl.searchParams.get("by") === "survivor" ? "survivor" : "user";
  const withWinnerPick = req.nextUrl.searchParams.get("with_winner_pick") !== "false";

  const season = await getCurrentSeason();
  if (!season) return NextResponse.json({ episodes: [], series: [] });

  const { data: episodes, error: episodesError } = await supabaseAdmin
    .from("episodes")
    .select("id, number, title, is_current")
    .eq("season_id", season.id)
    .order("number", { ascending: true });
  if (episodesError) return NextResponse.json({ error: episodesError.message }, { status: 500 });

  const episodeIds = (episodes || []).map((e) => e.id);
  if (episodeIds.length === 0) return NextResponse.json({ episodes: [], series: [] });

  if (by === "user") {
    const { game, denied } = await requireGame(req);
    if (denied) return denied;
    const [players, { data: points, error: pointsError }] =
      await Promise.all([
        getGamePlayers(game.id),
        supabaseAdmin
          .from(withWinnerPick ? "user_episode_points_with_winner_pick" : "user_episode_points")
          .select("user_id, episode_id, points")
          .eq("game_id", game.id)
          .in("episode_id", episodeIds),
      ]);
    if (pointsError) return NextResponse.json({ error: pointsError.message }, { status: 500 });

    const series = players.map((u) => {
      const rowPoints: Record<string, number> = {};
      for (const row of points || []) {
        if (row.user_id === u.id) rowPoints[row.episode_id] = row.points || 0;
      }
      return { id: u.id, name: u.name, points: rowPoints };
    });

    return NextResponse.json({ episodes, series });
  }

  const [
    { data: survivors, error: survivorsError },
    { data: points, error: pointsError },
    { data: eliminationEvents, error: eliminationError },
  ] = await Promise.all([
    supabaseAdmin
      .from("survivors")
      .select("id, name, eliminated")
      .eq("season_id", season.id),
    supabaseAdmin
      .from("survivor_episode_points")
      .select("survivor_id, episode_id, points")
      .in("episode_id", episodeIds),
    // The episode an eliminated survivor went out in, read off the Eliminated
    // event that was logged for them (see lib/eventTriggers.ts) — there's no
    // separate column for this, the event log is the source of truth.
    supabaseAdmin
      .from("events")
      .select("survivor_id, episodes!inner(number), event_types!inner(subcategory, name)")
      .in("episode_id", episodeIds)
      .eq("event_types.subcategory", ELIMINATED)
      .in("event_types.name", ELIMINATION_EVENT_NAMES),
  ]);
  if (survivorsError) return NextResponse.json({ error: survivorsError.message }, { status: 500 });
  if (pointsError) return NextResponse.json({ error: pointsError.message }, { status: 500 });
  if (eliminationError)
    return NextResponse.json({ error: eliminationError.message }, { status: 500 });

  const eliminatedEpisodeNumbers = new Map<string, number>();
  for (const row of eliminationEvents || []) {
    const episode = row.episodes as unknown as { number: number } | null;
    if (episode) eliminatedEpisodeNumbers.set(row.survivor_id, episode.number);
  }

  const series = (survivors || []).map((s) => {
    const rowPoints: Record<string, number> = {};
    for (const row of points || []) {
      if (row.survivor_id === s.id) rowPoints[row.episode_id] = row.points || 0;
    }
    return {
      id: s.id,
      name: s.name,
      eliminated: s.eliminated,
      eliminatedEpisodeNumber: eliminatedEpisodeNumbers.get(s.id) ?? null,
      points: rowPoints,
    };
  });

  return NextResponse.json({ episodes, series });
}
