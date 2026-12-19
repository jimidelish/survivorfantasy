import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { requireGame } from "@/lib/games";
import { MAX_MULTIPLIER_PER_SURVIVOR } from "@/lib/types";
import { computeMultiplierBudget } from "@/lib/multiplierBudget";
import { getWatchProgress } from "@/lib/watchProgress";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { user, game, denied } = await requireGame(req);
  if (denied) return denied;

  const episodeId = req.nextUrl.searchParams.get("episode_id");
  if (!episodeId) {
    return NextResponse.json({ error: "episode_id query param is required." }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from("picks")
    .select("id, user_id, episode_id, survivor_id, multiplier")
    .eq("game_id", game.id)
    .eq("user_id", user.id)
    .eq("episode_id", episodeId);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function POST(req: NextRequest) {
  const { user, game, denied } = await requireGame(req);
  if (denied) return denied;

  const body = await req.json();
  const { episode_id } = body;
  const user_id = user.id;
  const picks: { survivor_id: string; multiplier: number }[] = body.picks || [];

  if (!episode_id) {
    return NextResponse.json({ error: "episode_id is required." }, { status: 400 });
  }

  if (picks.length === 0) {
    return NextResponse.json({ error: "Select at least one survivor." }, { status: 400 });
  }
  const survivorIds = picks.map((p) => p.survivor_id);
  if (new Set(survivorIds).size !== survivorIds.length) {
    return NextResponse.json({ error: "Duplicate survivor in picks." }, { status: 400 });
  }
  if (
    picks.some(
      (p) =>
        !Number.isInteger(p.multiplier) ||
        p.multiplier < 1 ||
        p.multiplier > MAX_MULTIPLIER_PER_SURVIVOR
    )
  ) {
    return NextResponse.json(
      { error: `Each survivor's multiplier must be between 1 and ${MAX_MULTIPLIER_PER_SURVIVOR}.` },
      { status: 400 }
    );
  }

  const { data: episode, error: episodeError } = await supabaseAdmin
    .from("episodes")
    .select("id, number, locked")
    .eq("id", episode_id)
    .single();

  if (episodeError || !episode) {
    return NextResponse.json({ error: "Episode not found." }, { status: 404 });
  }
  if (episode.locked) {
    return NextResponse.json(
      { error: "Picks are locked for this episode." },
      { status: 403 }
    );
  }

  // Even if an admin unlocks it, you can't pick once you've seen the results.
  const watch = await getWatchProgress(user_id);
  if (watch.error) return NextResponse.json({ error: watch.error }, { status: 500 });
  if (watch.progress && episode.number <= watch.progress.watchedThrough) {
    return NextResponse.json(
      { error: "You've marked this episode as watched, so its picks can't be changed." },
      { status: 403 }
    );
  }

  // The budget depends on standings as of the previous episode, so it's
  // computed dynamically rather than stored anywhere.
  const { budget } = await computeMultiplierBudget(game.id, user_id, episode_id);
  const totalMultiplier = picks.reduce((sum, p) => sum + p.multiplier, 0);
  if (totalMultiplier !== budget) {
    return NextResponse.json(
      {
        error: `Multipliers must add up to exactly your budget of ${budget} for this episode. Yours add up to ${totalMultiplier}.`,
      },
      { status: 400 }
    );
  }

  const { error: deleteError } = await supabaseAdmin
    .from("picks")
    .delete()
    .eq("game_id", game.id)
    .eq("user_id", user_id)
    .eq("episode_id", episode_id);

  if (deleteError) return NextResponse.json({ error: deleteError.message }, { status: 500 });

  const rows = picks.map((p) => ({
    game_id: game.id,
    user_id,
    episode_id,
    survivor_id: p.survivor_id,
    multiplier: p.multiplier,
  }));

  const { data, error: insertError } = await supabaseAdmin.from("picks").insert(rows).select();

  if (insertError) return NextResponse.json({ error: insertError.message }, { status: 500 });
  return NextResponse.json(data);
}
