import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

// Adds, changes or removes one member of a game. Removing keeps their scores.
// Body: { user_id, left?, is_handicap? }
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const params = await props.params;

  const { user_id, left, is_handicap } = await req.json();
  if (!user_id) return NextResponse.json({ error: "user_id is required." }, { status: 400 });
  const { error } = await supabaseAdmin.from("game_members").upsert(
    {
      game_id: params.id,
      user_id,
      ...(typeof left === "boolean" ? { left_at: left ? new Date().toISOString() : null } : {}),
      ...(typeof is_handicap === "boolean" ? { is_handicap } : {}),
    },
    { onConflict: "game_id,user_id" }
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
