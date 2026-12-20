import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { checkPassword, getPasswordHash } from "@/lib/playerPasswords";
import { endSession, getSessionUser, requireUser, safeEqual, startSession } from "@/lib/session";

export const dynamic = "force-dynamic";

// Who this browser is signed in as, or null.
export async function GET(req: NextRequest) {
  return NextResponse.json({ user: await getSessionUser(req) });
}

// Signs in someone who hasn't connected Google: with their own password if
// they've set one, otherwise players by name and admins with the shared admin
// password. Body: { user_id, password? }
export async function POST(req: NextRequest) {
  const { user_id, password } = await req.json();
  const { data: user } = await supabaseAdmin
    .from("users")
    .select("id, name, is_admin, auth_user_id")
    .eq("id", String(user_id))
    .maybeSingle();
  if (!user) return NextResponse.json({ error: "Player not found." }, { status: 404 });
  if (user.auth_user_id) {
    return NextResponse.json({ error: `${user.name} signs in with Google.` }, { status: 403 });
  }
  const passwordHash = await getPasswordHash(user.id);
  if (passwordHash) {
    const wrong = await checkPassword(user.id, String(password ?? ""));
    if (wrong) return NextResponse.json({ error: wrong.error }, { status: wrong.status });
  } else if (user.is_admin) {
    const expected = process.env.ADMIN_ACCESS_PASSWORD;
    if (!expected) {
      return NextResponse.json({ error: "Admin password isn't configured." }, { status: 500 });
    }
    if (!safeEqual(String(password ?? ""), expected)) {
      return NextResponse.json({ error: "Incorrect password." }, { status: 401 });
    }
  }
  const { auth_user_id: _, ...sessionUser } = user;
  const res = NextResponse.json({ user: sessionUser });
  startSession(
    res,
    user.id,
    passwordHash ? "own" : user.is_admin ? "password" : "name",
    passwordHash
  );
  return res;
}

// Changes the signed-in player's name. Body: { name }
export async function PATCH(req: NextRequest) {
  const { user, denied } = await requireUser(req);
  if (denied) return denied;

  const name = String((await req.json()).name ?? "").trim();
  if (!name || name.length > 30) {
    return NextResponse.json({ error: "Names can be 1 to 30 characters." }, { status: 400 });
  }
  const { error } = await supabaseAdmin.from("users").update({ name }).eq("id", user.id);
  if (error) {
    return error.code === "23505"
      ? NextResponse.json({ error: "Someone already has that name." }, { status: 409 })
      : NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ user: { ...user, name } });
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  endSession(res);
  return res;
}
