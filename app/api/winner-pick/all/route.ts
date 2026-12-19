import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { requireGame } from "@/lib/games";
import { hasNewRules } from "@/lib/seasonRules";
import { getWatchProgress } from "@/lib/watchProgress";

// Everyone's winner pick in this game, for Home. Weekly picks (since Season
// 52) are for the latest locked episode, but never past the one right after
// the last episode this viewer watched: later picks would give away who's
// still in. `episode_number` is null for Season 51's season-long picks.
export const dynamic = "force-dynamic";

const PEOPLE = "users(id, name), survivors(id, name, photo_url)";

export async function GET(req: NextRequest) {
  const { user, game, season, denied } = await requireGame(req);
  if (denied) return denied;

  let episode: { id: string; number: number } | null = null;
  if (hasNewRules(season.number)) {
    const watch = await getWatchProgress(user.id);
    if (!watch.progress) return NextResponse.json({ error: watch.error }, { status: 500 });
    const { data, error } = await supabaseAdmin
      .from("episodes")
      .select("id, number")
      .eq("season_id", season.id)
      .eq("locked", true)
      .lte("number", watch.progress.watchedThrough + 1)
      .order("number", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ weekly: true, episode_number: null, picks: [] });
    episode = data;
  }

  const { data, error } = episode
    ? await supabaseAdmin
        .from("weekly_winner_picks")
        .select(PEOPLE)
        .eq("game_id", game.id)
        .eq("episode_id", episode.id)
    : await supabaseAdmin.from("winner_picks").select(PEOPLE).eq("game_id", game.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const picks = (data || [])
    .map((row) => {
      const player = row.users as unknown as { id: string; name: string };
      const survivor = row.survivors as unknown as { name: string; photo_url: string | null };
      return {
        user_id: player.id,
        user_name: player.name,
        survivor_name: survivor.name,
        photo_url: survivor.photo_url,
      };
    })
    .sort((a, b) => a.user_name.localeCompare(b.user_name));
  return NextResponse.json({
    weekly: !!episode,
    episode_number: episode?.number ?? null,
    picks,
  });
}
