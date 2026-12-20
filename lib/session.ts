import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getPasswordHash } from "./playerPasswords";
import supabaseAdmin from "./supabaseAdmin";

// Who is making a request. A signed, expiring, httpOnly cookie holds the user
// id and how they proved it:
//   google   — signed in with the Google account connected to this user
//   own      — with the password they chose through their personal link
//   password — an admin who has done neither yet, via the shared admin password
//   name     — a player who has done neither yet, picked from the list
// The last two stop working the moment that user connects Google or sets their
// own password, and connecting Google also ends their password. What the
// browser keeps in localStorage only decides what the UI shows — never trust
// it, or a user_id sent in a request, on the server.
const COOKIE = "survivor_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 90;

export type SignInMethod = "google" | "own" | "password" | "name";

export interface SessionUser {
  id: string;
  name: string;
  is_admin: boolean;
}

// The password is part of the key for both kinds of password session, so
// changing it signs out everyone who used the old one.
function sign(
  userId: string,
  method: string,
  expires: string,
  passwordHash: string | null
): string | null {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const key =
    method === "password" ? process.env.ADMIN_ACCESS_PASSWORD : method === "own" ? passwordHash : "";
  if (!secret || key == null || (method === "password" && !key)) return null;
  return createHmac("sha256", secret)
    .update(JSON.stringify(["session", userId, method, expires, key]))
    .digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

function signatureMatches(expected: string | null, given: string): boolean {
  return !!expected && safeEqual(given, expected);
}

export async function getSessionUser(req: NextRequest): Promise<SessionUser | null> {
  const parts = (req.cookies.get(COOKIE)?.value ?? "").split(".");
  if (parts.length !== 4) return null;
  const [userId, method, expires, signature] = parts;
  if (!(Number(expires) > Date.now())) return null;
  // Everything but "own" can be checked before asking the database anything.
  if (method !== "own" && !signatureMatches(sign(userId, method, expires, null), signature)) {
    return null;
  }
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(userId)) return null;

  const { data: user, error } = await supabaseAdmin
    .from("users")
    .select("id, name, is_admin, auth_user_id")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(`Couldn't check who is signed in: ${error.message}`);
  if (!user) return null;

  if (method === "google") {
    if (!user.auth_user_id) return null;
  } else {
    if (user.auth_user_id) return null;
    const passwordHash = await getPasswordHash(user.id);
    if (method === "own") {
      if (!passwordHash || !signatureMatches(sign(userId, method, expires, passwordHash), signature)) {
        return null;
      }
    } else if (passwordHash || user.is_admin !== (method === "password")) {
      return null;
    }
  }
  const { auth_user_id: _, ...sessionUser } = user;
  return sessionUser;
}

type UserResult = { user: SessionUser; denied?: undefined } | { user?: undefined; denied: NextResponse };

//   const { user, denied } = await requireUser(req);
//   if (denied) return denied;
export async function requireUser(req: NextRequest): Promise<UserResult> {
  const user = await getSessionUser(req);
  if (user) return { user };
  return { denied: NextResponse.json({ error: "Sign in first." }, { status: 401 }) };
}

// Every route that changes shared game data starts with:
//   const denied = await requireAdmin(req);
//   if (denied) return denied;
export async function requireAdmin(req: NextRequest): Promise<NextResponse | null> {
  const user = await getSessionUser(req);
  if (user?.is_admin) return null;
  return NextResponse.json({ error: "Admins only." }, { status: user ? 403 : 401 });
}

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
} as const;

// "own" sessions also need the player's stored password hash.
export function startSession(
  res: NextResponse,
  userId: string,
  method: SignInMethod,
  passwordHash: string | null = null
) {
  const expires = String(Date.now() + MAX_AGE_SECONDS * 1000);
  const signature = sign(userId, method, expires, passwordHash);
  if (!signature) return;
  res.cookies.set(COOKIE, [userId, method, expires, signature].join("."), {
    ...COOKIE_OPTIONS,
    maxAge: MAX_AGE_SECONDS,
  });
}

export function endSession(res: NextResponse) {
  res.cookies.set(COOKIE, "", { ...COOKIE_OPTIONS, maxAge: 0 });
}
