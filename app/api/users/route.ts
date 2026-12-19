import { NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

// Players who haven't connected a Google account yet, so still sign in by
// name on the login page.
export async function GET() {
  const { data, error } = await supabaseAdmin
    .from("users")
    .select("id, name, is_admin")
    .is("auth_user_id", null)
    .order("name", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}
