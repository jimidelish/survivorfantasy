import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { requireGame } from "@/lib/games";
import { getLatePassStatus } from "@/lib/latePasses";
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
    .select("id, user_id, episode_id, survivor_id, multiplier, is_auto, survivors(name, photo_url)")
    .eq("game_id", game.id)
    .eq("user_id", user.id)
    .eq("episode_id", episodeId);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function POST(req: NextRequest) {
  const { user, game, season, denied } = await requireGame(req);
  if (denied) return denied;

  const body = await req.json();
  const { episode_id } = body;
  // After the deadline, with a late pass. May also change the winner pick.
  const useLatePass = body.late_pass === true;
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
  if (useLatePass) {
    const { canUseLatePass } = await getLatePassStatus(season, game.id, user_id, episode_id);
    if (!canUseLatePass) {
      return NextResponse.json({ error: "You can't use a late pass here." }, { status: 403 });
    }
  } else if (episode.locked) {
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
      { error: "This episode is marked as watched for you, so its picks can't be changed." },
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

  const winnerId = useLatePass && body.winner_survivor_id ? String(body.winner_survivor_id) : null;
  const ids = winnerId ? [...survivorIds, winnerId] : survivorIds;
  const { data: cast } = await supabaseAdmin
    .from("survivors")
    .select("id, is_host")
    .eq("season_id", season.id)
    .in("id", ids);
  const known = new Map((cast || []).map((c) => [c.id, c.is_host]));
  if (ids.some((id) => !known.has(id)) || (winnerId && known.get(winnerId))) {
    return NextResponse.json({ error: "Pick survivors from this season." }, { status: 400 });
  }

  if (useLatePass) {
    // Spent before saving. The primary key stops one pass counting twice.
    const { error: passError } = await supabaseAdmin
      .from("late_passes")
      .insert({ game_id: game.id, user_id, episode_id });
    if (passError) {
      return NextResponse.json({ error: "That late pass didn't go through." }, { status: 409 });
    }
    if (winnerId) {
      const { error: winnerError } = await supabaseAdmin
        .from("weekly_winner_picks")
        .upsert(
          { game_id: game.id, user_id, episode_id, survivor_id: winnerId },
          { onConflict: "game_id,user_id,episode_id" }
        );
      if (winnerError) return NextResponse.json({ error: winnerError.message }, { status: 500 });
    }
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
