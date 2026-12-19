import { NextRequest, NextResponse } from "next/server";
import { requireGame } from "@/lib/games";
import { computeMultiplierBudget } from "@/lib/multiplierBudget";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { user, game, denied } = await requireGame(req);
  if (denied) return denied;

  const episodeId = req.nextUrl.searchParams.get("episode_id");
  if (!episodeId) {
    return NextResponse.json({ error: "episode_id query param is required." }, { status: 400 });
  }

  const budget = await computeMultiplierBudget(game.id, user.id, episodeId);
  return NextResponse.json(budget);
}
