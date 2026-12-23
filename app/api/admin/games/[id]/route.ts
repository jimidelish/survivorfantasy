import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

// Renames a game. Body: { name }
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const params = await props.params;

  const name = String((await req.json()).name ?? "").trim();
  if (!name || name.length > 40) {
    return NextResponse.json({ error: "Give the game a name of up to 40 characters." }, { status: 400 });
  }
  const { error } = await supabaseAdmin.from("games").update({ name }).eq("id", params.id);
  if (error) {
    return error.code === "23505"
      ? NextResponse.json({ error: "There's already a game with that name." }, { status: 409 })
      : NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
