import { NextRequest, NextResponse } from "next/server";
import { getCurrentSeason } from "@/lib/currentSeason";
import { getMyGames, pickGame, rememberGame } from "@/lib/games";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// This season's games the signed-in user is in, and the one they're viewing.
export async function GET(req: NextRequest) {
  const { user, denied } = await requireUser(req);
  if (denied) return denied;

  const season = await getCurrentSeason();
  const games = season ? await getMyGames(user.id, season) : [];
  return NextResponse.json({ games, current: pickGame(req, games) });
}

// Switches the game this browser is viewing. Body: { game_id }
export async function PATCH(req: NextRequest) {
  const { user, denied } = await requireUser(req);
  if (denied) return denied;

  const { game_id } = await req.json();
  const season = await getCurrentSeason();
  const games = season ? await getMyGames(user.id, season) : [];
  const game = games.find((g) => g.id === game_id);
  if (!game) return NextResponse.json({ error: "You're not in that game." }, { status: 404 });
  const res = NextResponse.json({ games, current: game });
  rememberGame(res, game.id);
  return res;
}
