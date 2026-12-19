import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { requireGame } from "@/lib/games";
import { WINNER_POINTS_PER_SURVIVOR, hasNewRules } from "@/lib/seasonRules";
import { getWatchProgress } from "@/lib/watchProgress";

// The signed-in player's winner pick. Since Season 52 it's a weekly pick
// (weekly_winner_picks); Season 51 had one for the whole season
// (winner_picks), which is read-only now.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { user, game, season, denied } = await requireGame(req);
  if (denied) return denied;

  if (!hasNewRules(season.number)) {
    const { data, error } = await supabaseAdmin
      .from("winner_picks")
      .select("survivor_id")
      .eq("user_id", user.id)
      .eq("game_id", game.id)
      .maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ weekly: false, survivor_id: data?.survivor_id ?? null });
  }

  const episodeId = req.nextUrl.searchParams.get("episode_id") ?? "";
  const { data: episode } = await supabaseAdmin
    .from("episodes")
    .select("number, locked")
    .eq("id", episodeId)
    .eq("season_id", season.id)
    .maybeSingle();
  if (!episode) return NextResponse.json({ error: "Episode not found." }, { status: 404 });

  const [picks, exits, left, watch] = await Promise.all([
    supabaseAdmin
      .from("weekly_winner_picks")
      .select("survivor_id, episodes!inner(number)")
      .eq("user_id", user.id)
      .eq("game_id", game.id)
      .lte("episodes.number", episode.number),
    supabaseAdmin.from("survivor_exits").select("survivor_id, episode_number").eq("season_id", season.id),
    supabaseAdmin
      .from("episode_survivors_left")
      .select("survivors_left")
      .eq("episode_id", episodeId)
      .single(),
    getWatchProgress(user.id),
  ]);
  const error = picks.error || exits.error || left.error;
  if (error || !watch.progress) {
    return NextResponse.json({ error: error?.message ?? watch.error }, { status: 500 });
  }

  const numberOf = (p: { episodes: unknown }) => (p.episodes as { number: number }).number;
  const latest = [...picks.data!].sort((a, b) => numberOf(b) - numberOf(a))[0];
  const saved = !!latest && numberOf(latest) === episode.number;
  let survivorId: string | null = latest?.survivor_id ?? null;
  if (!saved) {
    // Unchanged, so last week's pick stands unless they're out. If that
    // happened in an episode this player hasn't watched, don't give it away.
    const seen = Math.min(watch.progress.watchedThrough, episode.number - 1);
    const exit = exits.data!.find((x) => x.survivor_id === survivorId);
    if (episode.locked || (exit && (exit.episode_number === null || exit.episode_number <= seen))) {
      survivorId = null;
    }
  }
  return NextResponse.json({
    weekly: true,
    survivor_id: survivorId,
    points:
      episode.number - 1 <= watch.progress.watchedThrough
        ? left.data!.survivors_left * WINNER_POINTS_PER_SURVIVOR
        : null,
  });
}

// Body: { episode_id, survivor_id }
export async function POST(req: NextRequest) {
  const { user, game, season, denied } = await requireGame(req);
  if (denied) return denied;

  const { episode_id, survivor_id } = await req.json();
  if (!hasNewRules(season.number)) {
    return NextResponse.json({ error: "Winner picks are locked for this season." }, { status: 403 });
  }
  const [{ data: episode }, { data: survivor }, watch] = await Promise.all([
    supabaseAdmin
      .from("episodes")
      .select("number, locked")
      .eq("id", String(episode_id))
      .eq("season_id", season.id)
      .maybeSingle(),
    supabaseAdmin
      .from("survivors")
      .select("id")
      .eq("id", String(survivor_id))
      .eq("season_id", season.id)
      .eq("is_host", false)
      .maybeSingle(),
    getWatchProgress(user.id),
  ]);
  if (!episode) return NextResponse.json({ error: "Episode not found." }, { status: 404 });
  if (!survivor) return NextResponse.json({ error: "Pick someone from the cast." }, { status: 400 });
  if (!watch.progress) return NextResponse.json({ error: watch.error }, { status: 500 });
  if (episode.locked || episode.number <= watch.progress.watchedThrough) {
    return NextResponse.json({ error: "Winner picks are locked for this episode." }, { status: 403 });
  }

  const { error } = await supabaseAdmin.from("weekly_winner_picks").upsert(
    {
      game_id: game.id,
      user_id: user.id,
      episode_id,
      survivor_id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "game_id,user_id,episode_id" }
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ survivor_id });
}
