import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { getCurrentSeason } from "@/lib/currentSeason";
import { joinGame } from "@/lib/games";
import { getSessionUser, requireAdmin } from "@/lib/session";

// Games for a season (?season_id=, else the current one), with members.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  const seasonId = req.nextUrl.searchParams.get("season_id") ?? (await getCurrentSeason())?.id;
  if (!seasonId) return NextResponse.json([]);
  const { data, error } = await supabaseAdmin
    .from("games")
    .select("id, name, join_code, game_members(user_id, is_handicap, left_at, users(name))")
    .eq("season_id", seasonId)
    .order("created_at", { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(
    data.map(({ game_members, ...game }) => ({
      ...game,
      members: game_members
        .map((m) => ({
          user_id: m.user_id,
          name: (m.users as unknown as { name: string }).name,
          is_handicap: m.is_handicap,
          left: m.left_at !== null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
  );
}

// Creates a game for the current season, with whoever made it as its first
// member. Body: { name }
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  const { name } = await req.json();
  const trimmed = String(name ?? "").trim();
  if (!trimmed || trimmed.length > 40) {
    return NextResponse.json({ error: "Give the game a name of up to 40 characters." }, { status: 400 });
  }
  const season = await getCurrentSeason();
  if (!season) return NextResponse.json({ error: "No current season." }, { status: 400 });

  const { data, error } = await supabaseAdmin
    .from("games")
    .insert({ season_id: season.id, name: trimmed })
    .select("id")
    .single();
  if (error) {
    return error.code === "23505"
      ? NextResponse.json({ error: "There's already a game with that name." }, { status: 409 })
      : NextResponse.json({ error: error.message }, { status: 500 });
  }
  const user = await getSessionUser(req);
  const joinError = user && (await joinGame(data.id, user.id));
  if (joinError) return NextResponse.json({ error: joinError }, { status: 500 });
  return NextResponse.json({ id: data.id });
}
