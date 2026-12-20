import { NextResponse } from "next/server";
import { usersWithPasswords } from "@/lib/playerPasswords";
import supabaseAdmin from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

// Players who haven't connected a Google account, so pick their name on the
// login page. has_password: they've set their own password and must enter it.
export async function GET() {
  const { data, error } = await supabaseAdmin
    .from("users")
    .select("id, name, is_admin")
    .is("auth_user_id", null)
    .order("name", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const withPassword = await usersWithPasswords();
  return NextResponse.json(data.map((u) => ({ ...u, has_password: withPassword.has(u.id) })));
}
