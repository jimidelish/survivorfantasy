import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { AUTH_COOKIE, PendingSignIn, finishGoogleSignIn, hashToken } from "@/lib/googleAuth";
import { findJoinableGame, joinGame, rememberGame } from "@/lib/games";
import { startSession } from "@/lib/session";

export const dynamic = "force-dynamic";

// Where Google sends people back to. Works out which player they are, starts
// their session, and returns to the login page, which finishes up in the
// browser. Codes in ?error= are explained there.
export async function GET(req: NextRequest) {
  function back(query: string, userId?: string) {
    const res = NextResponse.redirect(new URL(`/login?${query}`, req.nextUrl.origin));
    res.cookies.set(AUTH_COOKIE, "", { path: "/api/auth", maxAge: 0 });
    if (userId) startSession(res, userId, "google");
    return res;
  }

  let pending: PendingSignIn;
  try {
    pending = JSON.parse(req.cookies.get(AUTH_COOKIE)?.value ?? "");
  } catch {
    return back("error=expired");
  }
  const code = req.nextUrl.searchParams.get("code");
  const google = code
    ? await finishGoogleSignIn(code, pending.verifier, `${req.nextUrl.origin}/api/auth/callback`)
    : null;
  if (!google) return back("error=google");

  const { data: existing, error } = await supabaseAdmin
    .from("users")
    .select("id")
    .eq("auth_user_id", google.authUserId)
    .maybeSingle();
  if (error) return back("error=google");

  if (existing) {
    if (pending.link) return back("error=already_connected");
    if (pending.join) {
      const res = NextResponse.redirect(
        new URL(`/join/${encodeURIComponent(pending.join)}`, req.nextUrl.origin)
      );
      startSession(res, existing.id, "google");
      return res;
    }
    return back("signed_in=1", existing.id);
  }

  // A new player, straight into the game they were invited to.
  if (pending.join) {
    const game = await findJoinableGame(pending.join);
    if (!game?.open) return back("error=join_closed");
    const userId = await createPlayer(google.authUserId, google.firstName);
    if (!userId || (await joinGame(game.id, userId))) return back("error=google");
    const res = back("signed_in=1", userId);
    rememberGame(res, game.id);
    return res;
  }
  if (!pending.link) return back("error=unknown");

  const hash = hashToken(pending.link);
  const { data: link } = await supabaseAdmin
    .from("player_links")
    .select("user_id")
    .eq("token_hash", hash)
    .maybeSingle();
  if (!link) return back("error=bad_link");

  // Only connects a player who isn't connected yet, so a link works once.
  const { data: connected } = await supabaseAdmin
    .from("users")
    .update({ auth_user_id: google.authUserId })
    .eq("id", link.user_id)
    .is("auth_user_id", null)
    .select("id")
    .maybeSingle();
  if (!connected) return back("error=bad_link");
  await supabaseAdmin.from("player_passwords").delete().eq("user_id", connected.id);
  await supabaseAdmin.from("player_links").delete().eq("token_hash", hash);
  return back("signed_in=1", connected.id);
}

// Names are unique, so a second Alex becomes "Alex 2". They can change it.
async function createPlayer(authUserId: string, firstName: string): Promise<string | null> {
  const base = firstName.slice(0, 25);
  for (let n = 1; n <= 20; n++) {
    const { data, error } = await supabaseAdmin
      .from("users")
      .insert({ name: n === 1 ? base : `${base} ${n}`, auth_user_id: authUserId })
      .select("id")
      .single();
    if (data) return data.id;
    if (error.code !== "23505") return null;
  }
  return null;
}
