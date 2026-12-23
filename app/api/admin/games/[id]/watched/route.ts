import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { LATE_PASSES_PER_SEASON } from "@/lib/seasonRules";
import { requireAdmin } from "@/lib/session";
import { GameWatchStatus } from "@/lib/types";
import { loadEpisodes } from "@/lib/watchProgress";

// Lets an admin record who in a game has watched an episode, so players don't
// have to. Progress is per person, not per game: marking someone here also
// shows them results in any other game they're in.
export const dynamic = "force-dynamic";

async function loadGame(gameId: string) {
  const { data: game, error } = await supabaseAdmin
    .from("games")
    .select("season_id, game_members(user_id, left_at, users(name))")
    .eq("id", gameId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!game) return null;
  const members = game.game_members
    .filter((m) => !m.left_at)
    .map((m) => ({
      user_id: m.user_id as string,
      name: (m.users as unknown as { name: string }).name,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const [episodes, progress] = await Promise.all([
    loadEpisodes(game.season_id),
    supabaseAdmin
      .from("watch_progress")
      .select("user_id, watched_through")
      .eq("season_id", game.season_id)
      .in("user_id", members.map((m) => m.user_id)),
  ]);
  if (progress.error) throw new Error(progress.error.message);
  const watched = new Map(
    progress.data.map((p) => [p.user_id as string, p.watched_through as number])
  );
  return { seasonId: game.season_id as string, members, episodes, watched };
}

async function status(gameId: string) {
  const game = await loadGame(gameId);
  if (!game) return NextResponse.json({ error: "Game not found." }, { status: 404 });
  const ids = game.members.map((m) => m.user_id);

  const [memberships, autoPicks, passes] = await Promise.all([
    supabaseAdmin
      .from("game_members")
      .select("user_id, games!inner(id, name, season_id)")
      .eq("games.season_id", game.seasonId)
      .neq("game_id", gameId)
      .is("left_at", null)
      .in("user_id", ids),
    supabaseAdmin
      .from("picks")
      .select("user_id, game_id, episodes!inner(number, season_id)")
      .eq("episodes.season_id", game.seasonId)
      .eq("is_auto", true)
      .in("user_id", ids),
    supabaseAdmin
      .from("late_passes")
      .select("user_id, game_id, games!inner(season_id)")
      .eq("games.season_id", game.seasonId)
      .in("user_id", ids),
  ]);
  const error = memberships.error || autoPicks.error || passes.error;
  if (error) throw new Error(error.message);

  const body: GameWatchStatus = {
    episodes: game.episodes.filter((e) => e.aired).map((e) => e.number),
    members: game.members.map((m) => {
      const watchedThrough = game.watched.get(m.user_id) ?? 0;
      // Episodes where they could still swap automatic picks with a late pass.
      const open = autoPicks
        .data!.filter(
          (p) =>
            p.user_id === m.user_id &&
            passes.data!.filter((x) => x.user_id === p.user_id && x.game_id === p.game_id).length <
              LATE_PASSES_PER_SEASON
        )
        .map((p) => (p.episodes as unknown as { number: number }).number)
        .filter((n) => n > watchedThrough);
      return {
        ...m,
        watched_through: watchedThrough,
        late_pass_episodes: Array.from(new Set(open)).sort((a, b) => a - b),
        other_games: memberships
          .data!.filter((x) => x.user_id === m.user_id)
          .map((x) => (x.games as unknown as { name: string }).name),
      };
    }),
  };
  return NextResponse.json(body);
}

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const params = await props.params;
  try {
    return await status(params.id);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

// Body: { episode_number, mark: [user_id], unmark: [user_id] }. Marking shows
// everything through that episode; unmarking hides it and anything later.
// People already where the admin wants them are left alone.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const params = await props.params;

  const { episode_number, mark, unmark } = await req.json();
  if (!Number.isInteger(episode_number) || !Array.isArray(mark) || !Array.isArray(unmark)) {
    return NextResponse.json(
      { error: "episode_number, mark and unmark are required." },
      { status: 400 }
    );
  }
  try {
    const game = await loadGame(params.id);
    if (!game) return NextResponse.json({ error: "Game not found." }, { status: 404 });
    if (!game.episodes.some((e) => e.number === episode_number && e.aired)) {
      return NextResponse.json({ error: "That episode hasn't aired yet." }, { status: 400 });
    }
    if ([...mark, ...unmark].some((id) => !game.members.some((m) => m.user_id === id))) {
      return NextResponse.json({ error: "Someone there isn't in this game." }, { status: 400 });
    }

    const before = Math.max(
      0,
      ...game.episodes.map((e) => e.number).filter((n) => n < episode_number)
    );
    const at = (id: string) => game.watched.get(id) ?? 0;
    const rows = [
      ...mark
        .filter((id) => at(id) < episode_number && !unmark.includes(id))
        .map((id) => ({ user_id: id, watched_through: episode_number as number })),
      ...unmark
        .filter((id) => at(id) >= episode_number)
        .map((id) => ({ user_id: id, watched_through: before })),
    ].map((r) => ({ ...r, season_id: game.seasonId, updated_at: new Date().toISOString() }));
    if (rows.length > 0) {
      const { error } = await supabaseAdmin
        .from("watch_progress")
        .upsert(rows, { onConflict: "user_id,season_id" });
      if (error) throw new Error(error.message);
    }
    return await status(params.id);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
