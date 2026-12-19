import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { AUTH_COOKIE, PendingSignIn, finishGoogleSignIn, hashToken } from "@/lib/googleAuth";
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
  const google = code ? await finishGoogleSignIn(code, pending.verifier) : null;
  if (!google) return back("error=google");

  const { data: existing, error } = await supabaseAdmin
    .from("users")
    .select("id")
    .eq("auth_user_id", google.authUserId)
    .maybeSingle();
  if (error) return back("error=google");

  if (existing) {
    if (pending.link) return back("error=already_connected");
    return back("signed_in=1", existing.id);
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
  await supabaseAdmin.from("player_links").delete().eq("token_hash", hash);
  return back("signed_in=1", connected.id);
}
