import { NextRequest, NextResponse } from "next/server";
import { findJoinableGame, joinGame, rememberGame } from "@/lib/games";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// What a join link is for. Public, since people open it before signing in.
export async function GET(req: NextRequest) {
  const game = await findJoinableGame(req.nextUrl.searchParams.get("code") ?? "");
  if (!game) return NextResponse.json({ error: "This join link doesn't work." }, { status: 404 });
  return NextResponse.json({ name: game.name, season_number: game.seasonNumber, open: game.open });
}

// Body: { code }
export async function POST(req: NextRequest) {
  const { user, denied } = await requireUser(req);
  if (denied) return denied;

  const { code } = await req.json();
  const game = await findJoinableGame(String(code ?? ""));
  if (!game) return NextResponse.json({ error: "This join link doesn't work." }, { status: 404 });
  if (!game.open) {
    return NextResponse.json(
      { error: "This season has started, so only an admin can add you now." },
      { status: 403 }
    );
  }
  const error = await joinGame(game.id, user.id);
  if (error) return NextResponse.json({ error }, { status: 500 });
  const res = NextResponse.json({ ok: true });
  rememberGame(res, game.id);
  return res;
}
