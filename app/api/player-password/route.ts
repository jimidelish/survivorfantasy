import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { hashToken } from "@/lib/googleAuth";
import { passwordProblem, setPassword } from "@/lib/playerPasswords";
import { startSession } from "@/lib/session";

export const dynamic = "force-dynamic";

// Sets a player's own password and signs them in. The unused personal link is
// what proves who they are, so being signed in isn't needed (or enough: anyone
// can sign in by name until a player is set up). Body: { token, password }
export async function POST(req: NextRequest) {
  const body = await req.json();
  const password = String(body.password ?? "");
  const problem = passwordProblem(password);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  // Deleting it first means a link works once.
  const { data: link, error } = await supabaseAdmin
    .from("player_links")
    .delete()
    .eq("token_hash", hashToken(String(body.token ?? "")))
    .select("user_id")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!link) {
    return NextResponse.json(
      { error: "That personal link has already been used or replaced. Ask an admin for a new one." },
      { status: 400 }
    );
  }

  const passwordHash = await setPassword(link.user_id, password);
  const res = NextResponse.json({ ok: true });
  startSession(res, link.user_id, "own", passwordHash);
  return res;
}
