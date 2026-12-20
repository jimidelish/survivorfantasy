import { NextRequest, NextResponse } from "next/server";

// The one address players use. Vercel also serves the live app at long
// per-deployment addresses, where Google refuses to sign anyone in (it only
// accepts return addresses listed on the Google client) and sign-in cookies
// don't carry over, so those go here instead. To change it, first add
// https://<new host>/api/auth/callback to the Google client.
const MAIN_HOST = "survivorfantasy-pi.vercel.app";

export function middleware(req: NextRequest) {
  if (process.env.VERCEL_ENV !== "production" || req.headers.get("host") === MAIN_HOST) {
    return NextResponse.next();
  }
  // Browsers keep the part after "#", so personal links still work.
  return NextResponse.redirect(
    `https://${MAIN_HOST}${req.nextUrl.pathname}${req.nextUrl.search}`
  );
}

export const config = { matcher: ["/((?!api/|_next/|.*\\..*).*)"] };
