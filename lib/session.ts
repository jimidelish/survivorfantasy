import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "./supabaseAdmin";

// Who is making a request. A signed, expiring, httpOnly cookie holds the user
// id and how they proved it:
//   google   — signed in with the Google account connected to this user
//   password — an admin who hasn't connected Google yet, via the admin password
//   name     — a player who hasn't connected Google yet, picked from the list
// The last two stop working the moment that user connects Google. What the
// browser keeps in localStorage only decides what the UI shows — never trust
// it, or a user_id sent in a request, on the server.
const COOKIE = "survivor_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 90;

export type SignInMethod = "google" | "password" | "name";

export interface SessionUser {
  id: string;
  name: string;
  is_admin: boolean;
  is_handicap: boolean;
}

// The admin password is part of the key for password sessions, so changing
// it signs those admins out.
function sign(userId: string, method: string, expires: string): string | null {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const password = process.env.ADMIN_ACCESS_PASSWORD;
  if (!secret || (method === "password" && !password)) return null;
  return createHmac("sha256", secret)
    .update(JSON.stringify(["session", userId, method, expires, method === "password" ? password : ""]))
    .digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export async function getSessionUser(req: NextRequest): Promise<SessionUser | null> {
  const parts = (req.cookies.get(COOKIE)?.value ?? "").split(".");
  if (parts.length !== 4) return null;
  const [userId, method, expires, signature] = parts;
  const expected = sign(userId, method, expires);
  if (!expected || !safeEqual(signature, expected) || Number(expires) <= Date.now()) return null;

  const { data: user, error } = await supabaseAdmin
    .from("users")
    .select("id, name, is_admin, is_handicap, auth_user_id")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(`Couldn't check who is signed in: ${error.message}`);
  if (!user) return null;

  const valid =
    method === "google"
      ? !!user.auth_user_id
      : !user.auth_user_id && user.is_admin === (method === "password");
  if (!valid) return null;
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

export function startSession(res: NextResponse, userId: string, method: SignInMethod) {
  const expires = String(Date.now() + MAX_AGE_SECONDS * 1000);
  const signature = sign(userId, method, expires);
  if (!signature) return;
  res.cookies.set(COOKIE, [userId, method, expires, signature].join("."), {
    ...COOKIE_OPTIONS,
    maxAge: MAX_AGE_SECONDS,
  });
}

export function endSession(res: NextResponse) {
  res.cookies.set(COOKIE, "", { ...COOKIE_OPTIONS, maxAge: 0 });
}
