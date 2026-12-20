import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { newToken } from "@/lib/googleAuth";
import { usersWithPasswords } from "@/lib/playerPasswords";
import { requireAdmin } from "@/lib/session";

// Personal links that let an existing player connect Google or set their own
// password, from Admin > Players. A new one is also how a password is reset.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  const { data, error } = await supabaseAdmin
    .from("users")
    .select("id, name, is_admin, auth_user_id")
    .order("name", { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const withPassword = await usersWithPasswords();
  return NextResponse.json(
    data.map(({ auth_user_id, ...user }) => ({
      ...user,
      connected: !!auth_user_id,
      has_password: withPassword.has(user.id),
    }))
  );
}

// Makes a new link for a player, replacing any earlier one. It's only shown
// this once. Body: { user_id }
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  const { user_id } = await req.json();
  const { data: user } = await supabaseAdmin
    .from("users")
    .select("id, auth_user_id")
    .eq("id", String(user_id))
    .maybeSingle();
  if (!user) return NextResponse.json({ error: "Player not found." }, { status: 404 });
  if (user.auth_user_id) {
    return NextResponse.json({ error: "They've already connected Google." }, { status: 400 });
  }

  const { token, hash } = newToken();
  const { error } = await supabaseAdmin
    .from("player_links")
    .upsert(
      { user_id: user.id, token_hash: hash, created_at: new Date().toISOString() },
      { onConflict: "user_id" }
    );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // After the #, so the token never reaches server logs or link previews.
  return NextResponse.json({ url: `${req.nextUrl.origin}/connect#${token}` });
}
