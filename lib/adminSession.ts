import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";

// Server-side proof that someone entered the admin password: a signed,
// expiring, httpOnly cookie set by POST /api/admin/verify-password. Every
// route that changes game data calls requireAdmin() first. The is_admin flag
// the browser keeps in localStorage only decides what the UI shows — never
// trust it on the server.
export const ADMIN_COOKIE = "survivor_admin";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 90;

// The password is part of the key, so changing ADMIN_ACCESS_PASSWORD signs
// every admin out. Null (nobody is an admin) if either secret is missing.
function sign(expires: string): string | null {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const password = process.env.ADMIN_ACCESS_PASSWORD;
  if (!secret || !password) return null;
  return createHmac("sha256", secret)
    .update(JSON.stringify(["admin-session", password, expires]))
    .digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function isAdminRequest(req: NextRequest): boolean {
  const [expires, signature, ...rest] = (req.cookies.get(ADMIN_COOKIE)?.value ?? "").split(".");
  if (!expires || !signature || rest.length > 0) return false;
  const expected = sign(expires);
  return !!expected && safeEqual(signature, expected) && Number(expires) > Date.now();
}

// Returns the response to send back when the request isn't from an admin:
//   const denied = requireAdmin(req);
//   if (denied) return denied;
export function requireAdmin(req: NextRequest): NextResponse | null {
  if (isAdminRequest(req)) return null;
  return NextResponse.json(
    { error: "Admins only. Sign in again with the admin password." },
    { status: 401 }
  );
}

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.NODE_ENV === "production",
  path: "/",
} as const;

export function startAdminSession(res: NextResponse) {
  const expires = String(Date.now() + MAX_AGE_SECONDS * 1000);
  const signature = sign(expires);
  if (!signature) return;
  res.cookies.set(ADMIN_COOKIE, `${expires}.${signature}`, {
    ...COOKIE_OPTIONS,
    maxAge: MAX_AGE_SECONDS,
  });
}

export function endAdminSession(res: NextResponse) {
  res.cookies.set(ADMIN_COOKIE, "", { ...COOKIE_OPTIONS, maxAge: 0 });
}
