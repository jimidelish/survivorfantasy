import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Leaves a game. Scores so far stay on the board. Body: { game_id }
export async function POST(req: NextRequest) {
  const { user, denied } = await requireUser(req);
  if (denied) return denied;

  const { game_id } = await req.json();
  const { data, error } = await supabaseAdmin
    .from("game_members")
    .update({ left_at: new Date().toISOString() })
    .eq("game_id", String(game_id))
    .eq("user_id", user.id)
    .is("left_at", null)
    .select("game_id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (data.length === 0) {
    return NextResponse.json({ error: "You're not in that game." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
