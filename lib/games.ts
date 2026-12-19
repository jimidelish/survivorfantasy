import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "./supabaseAdmin";
import { getCurrentSeason } from "./currentSeason";
import { SessionUser, requireUser } from "./session";
import { GameMembership, Season } from "./types";

// A game is one group of friends playing one season. The cast, episodes,
// events, scoring and pick locks are shared by every game; picks, winner
// picks, standings and the catch-up bonus belong to a game.

// Which of their games a browser is looking at. Not secret and not trusted:
// it only ever chooses between games the user is a member of.
export const GAME_COOKIE = "survivor_game";

export function rememberGame(res: NextResponse, gameId: string) {
  res.cookies.set(GAME_COOKIE, gameId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

// The games a user is playing this season, oldest membership first.
export async function getMyGames(userId: string, season: Season): Promise<GameMembership[]> {
  const { data, error } = await supabaseAdmin
    .from("game_members")
    .select("is_handicap, games!inner(id, name, season_id)")
    .eq("user_id", userId)
    .eq("games.season_id", season.id)
    .is("left_at", null)
    .order("joined_at", { ascending: true });
  if (error) throw new Error(`Couldn't load games: ${error.message}`);
  return (data || []).map((row) => {
    const game = row.games as unknown as { id: string; name: string };
    return { id: game.id, name: game.name, is_handicap: row.is_handicap };
  });
}

export function pickGame(req: NextRequest, games: GameMembership[]): GameMembership | null {
  const chosen = req.cookies.get(GAME_COOKIE)?.value;
  return games.find((g) => g.id === chosen) ?? games[0] ?? null;
}

type GameResult =
  | { user: SessionUser; game: GameMembership; season: Season; denied?: undefined }
  | { user?: undefined; game?: undefined; season?: undefined; denied: NextResponse };

// For every route about one game's data:
//   const { user, game, season, denied } = await requireGame(req);
//   if (denied) return denied;
export async function requireGame(req: NextRequest): Promise<GameResult> {
  const { user, denied } = await requireUser(req);
  if (denied) return { denied };
  const season = await getCurrentSeason();
  const game = season && pickGame(req, await getMyGames(user.id, season));
  if (!game) {
    return {
      denied: NextResponse.json({ error: "You're not in a game this season." }, { status: 404 }),
    };
  }
  return { user, game, season };
}

// Everyone with scores in a game: current members, and people who left.
export async function getGamePlayers(gameId: string) {
  const { data, error } = await supabaseAdmin
    .from("game_members")
    .select("user_id, left_at, users!inner(name)")
    .eq("game_id", gameId);
  if (error) throw new Error(`Couldn't load players: ${error.message}`);
  return (data || []).map((row) => ({
    id: row.user_id as string,
    name: (row.users as unknown as { name: string }).name,
    left: row.left_at !== null,
  }));
}

// Join links work until the season's first episode locks. After that an
// admin has to add people.
export async function findJoinableGame(code: string) {
  const { data: game } = await supabaseAdmin
    .from("games")
    .select("id, name, season_id, seasons!inner(number)")
    .eq("join_code", code)
    .maybeSingle();
  if (!game) return null;
  const { data: first, error } = await supabaseAdmin
    .from("episodes")
    .select("locked")
    .eq("season_id", game.season_id)
    .order("number", { ascending: true })
    .limit(1)
    .maybeSingle();
  return {
    id: game.id as string,
    name: game.name as string,
    seasonNumber: (game.seasons as unknown as { number: number }).number,
    open: !error && !first?.locked,
  };
}

// Joining again after leaving brings back the same scores.
export async function joinGame(gameId: string, userId: string): Promise<string | null> {
  const { error } = await supabaseAdmin
    .from("game_members")
    .upsert({ game_id: gameId, user_id: userId, left_at: null }, { onConflict: "game_id,user_id" });
  return error?.message ?? null;
}
