import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { buildGameStats } from "@/lib/gameStats";
import { getGamePlayers, requireGame } from "@/lib/games";
import { getWatchProgress } from "@/lib/watchProgress";

// Season stats for the viewer's game (/stats). Only counts episodes they've
// watched, and unlike most of the app that's enforced here, since a total
// can't be trimmed in the browser.
export const dynamic = "force-dynamic";

const PAGE = 1000; // the most rows Supabase returns at once

type Page = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;

async function loadAll<T>(page: (from: number, to: number) => Page): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as T[]));
    if ((data?.length ?? 0) < PAGE) return rows;
  }
}

export async function GET(req: NextRequest) {
  const { user, game, season, denied } = await requireGame(req);
  if (denied) return denied;

  const watch = await getWatchProgress(user.id);
  if (!watch.progress) return NextResponse.json({ error: watch.error }, { status: 500 });

  const [episodes, eventTypes, survivors] = await Promise.all([
    supabaseAdmin
      .from("episodes")
      .select("id, number")
      .eq("season_id", season.id)
      .lte("number", watch.progress.watchedThrough)
      .order("number", { ascending: true }),
    supabaseAdmin.from("event_types").select("id, category, subcategory, name"),
    supabaseAdmin
      .from("survivors")
      .select("id, name, photo_url, is_host")
      .eq("season_id", season.id),
  ]);
  const error = episodes.error || eventTypes.error || survivors.error;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const ids = episodes.data!.map((e) => e.id);
  try {
    const [events, picks, players] = await Promise.all([
      loadAll<Parameters<typeof buildGameStats>[0]["events"][number]>((from, to) =>
        supabaseAdmin
          .from("events")
          .select("episode_id, survivor_id, event_type_id, point_value")
          .in("episode_id", ids)
          .order("id", { ascending: true })
          .range(from, to)
      ),
      loadAll<Parameters<typeof buildGameStats>[0]["picks"][number]>((from, to) =>
        supabaseAdmin
          .from("picks")
          .select("user_id, episode_id, survivor_id, multiplier")
          .eq("game_id", game.id)
          .in("episode_id", ids)
          .order("id", { ascending: true })
          .range(from, to)
      ),
      getGamePlayers(game.id),
    ]);
    return NextResponse.json(
      buildGameStats({
        episodes: episodes.data!,
        eventTypes: eventTypes.data!,
        survivors: survivors.data!,
        events,
        picks,
        players,
      })
    );
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
