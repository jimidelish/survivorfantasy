import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { getGamePlayers, requireGame } from "@/lib/games";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { game, season, denied } = await requireGame(req);
  if (denied) return denied;

  const maxEpisodeNumberParam = req.nextUrl.searchParams.get("max_episode_number");
  const maxEpisodeNumber = maxEpisodeNumberParam !== null ? Number(maxEpisodeNumberParam) : null;

  const totals = new Map<string, number>();
  const lastPoints = new Map<string, number>();

  if (maxEpisodeNumber !== null) {
    // How far the viewer has watched (lib/watchProgress.ts). Sums the
    // per-episode view through that episode instead of reading the
    // pre-aggregated season view.
    const { data: episodes, error: episodesError } = await supabaseAdmin
      .from("episodes")
      .select("id, number")
      .eq("season_id", season.id)
      .lte("number", maxEpisodeNumber);
    if (episodesError) return NextResponse.json({ error: episodesError.message }, { status: 500 });

    const episodeIds = (episodes || []).map((e) => e.id);
    const lastId = episodes?.find((e) => e.number === maxEpisodeNumber)?.id;
    if (episodeIds.length > 0) {
      const { data: points, error: pointsError } = await supabaseAdmin
        .from("user_episode_points_with_winner_pick")
        .select("user_id, episode_id, points")
        .eq("game_id", game.id)
        .in("episode_id", episodeIds);
      if (pointsError) return NextResponse.json({ error: pointsError.message }, { status: 500 });
      for (const row of points || []) {
        totals.set(row.user_id, (totals.get(row.user_id) || 0) + (row.points || 0));
        if (row.episode_id === lastId) lastPoints.set(row.user_id, row.points || 0);
      }
    }
  } else {
    // The "real" total, including the winner-pick bonus — see schema.sql's
    // comments on user_season_points vs user_season_points_with_winner_pick
    // if you ever need to compare against the bonus-free baseline.
    const { data: points, error: pointsError } = await supabaseAdmin
      .from("user_season_points_with_winner_pick")
      .select("user_id, points")
      .eq("game_id", game.id);
    if (pointsError) return NextResponse.json({ error: pointsError.message }, { status: 500 });
    for (const row of points || []) totals.set(row.user_id, row.points || 0);
  }

  const leaderboard = (await getGamePlayers(game.id))
    .map((u) => ({
      user_id: u.id,
      name: u.name,
      left: u.left,
      total_points: totals.get(u.id) || 0,
      last_points: lastPoints.get(u.id) || 0,
    }))
    .sort((a, b) => b.total_points - a.total_points);

  return NextResponse.json(leaderboard);
}
