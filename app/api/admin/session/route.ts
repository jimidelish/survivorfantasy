import { NextRequest, NextResponse } from "next/server";
import { endAdminSession, isAdminRequest } from "@/lib/adminSession";

export const dynamic = "force-dynamic";

// Whether this browser holds a valid admin session — see lib/adminSession.ts.
export async function GET(req: NextRequest) {
  return NextResponse.json({ admin: isAdminRequest(req) });
}

// Ends it, when someone switches to a non-admin account on the login page.
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  endAdminSession(res);
  return res;
}
