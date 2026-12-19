import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, PendingSignIn, googleEnabled, startGoogleSignIn } from "@/lib/googleAuth";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ enabled: await googleEnabled() });
}

// Starts Google sign-in and returns the Google address to go to.
// Body: { link?, join? } — see PendingSignIn.
export async function POST(req: NextRequest) {
  const { link, join } = await req.json();
  if (!(await googleEnabled())) {
    return NextResponse.json({ error: "Google sign-in isn't set up yet." }, { status: 503 });
  }
  const started = await startGoogleSignIn(`${req.nextUrl.origin}/api/auth/callback`);
  if (!started) {
    return NextResponse.json({ error: "Couldn't start Google sign-in. Try again." }, { status: 502 });
  }
  const pending: PendingSignIn = {
    verifier: started.verifier,
    link: link ? String(link) : undefined,
    join: join ? String(join) : undefined,
  };
  const res = NextResponse.json({ url: started.url });
  res.cookies.set(AUTH_COOKIE, JSON.stringify(pending), {
    httpOnly: true,
    sameSite: "lax", // must survive the trip back from Google
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth",
    maxAge: 600,
  });
  return res;
}
