import { NextRequest, NextResponse } from "next/server";
import { startAdminSession } from "@/lib/adminSession";

// Gate for selecting an admin account on the login page — a single shared
// passphrase (ADMIN_ACCESS_PASSWORD), not per-account credentials. A correct
// one also starts the admin session that every admin route checks — see
// lib/adminSession.ts.
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const password = (body.password as string) || "";

  const expected = process.env.ADMIN_ACCESS_PASSWORD;
  if (!expected) {
    return NextResponse.json(
      { error: "Admin password isn't configured. Set ADMIN_ACCESS_PASSWORD in environment variables." },
      { status: 500 }
    );
  }

  if (password !== expected) {
    return NextResponse.json({ ok: false, error: "Incorrect password." }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  startAdminSession(res);
  return res;
}
