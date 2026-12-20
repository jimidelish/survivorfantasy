import { createHash, randomBytes } from "crypto";
import { createClient } from "@supabase/supabase-js";

// Google sign-in only tells us which Google account someone has. After that the
// app uses its own session (lib/session.ts). There are two ways there and back:
// - With GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET set, Google sends people
//   straight back to this site, so its sign-in screen names this site.
// - Without them, the trip goes through Supabase, whose address Google shows.
// Both end with the same Supabase Auth user for the same Google account, so
// switching either way never disconnects a player.
export const AUTH_COOKIE = "survivor_auth"; // carries a sign-in through Google and back

export interface PendingSignIn {
  verifier: string; // PKCE: proves the same browser started and finished
  link?: string; // personal link token, to connect an existing player
  join?: string; // game join code, to create a new player
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL as string;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string;

function authClient(initial: Record<string, string> = {}) {
  const stored = new Map(Object.entries(initial));
  const client = createClient(url, anonKey, {
    auth: {
      flowType: "pkce",
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: "auth",
      storage: {
        getItem: (key) => stored.get(key) ?? null,
        setItem: (key, value) => void stored.set(key, value),
        removeItem: (key) => void stored.delete(key),
      },
    },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
  return { client, stored };
}

const VERIFIER_KEY = "auth-code-verifier";

function googleClient() {
  const id = process.env.GOOGLE_CLIENT_ID?.trim();
  const secret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return id && secret ? { id, secret } : null;
}

export async function googleEnabled(): Promise<boolean> {
  try {
    const res = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: anonKey },
      cache: "no-store",
    });
    return res.ok && (await res.json()).external?.google === true;
  } catch {
    return false;
  }
}

export async function startGoogleSignIn(redirectTo: string) {
  const google = googleClient();
  if (google) {
    const verifier = randomBytes(32).toString("base64url");
    const signIn = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    signIn.search = new URLSearchParams({
      client_id: google.id,
      redirect_uri: redirectTo,
      response_type: "code",
      scope: "openid email profile",
      prompt: "select_account",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    }).toString();
    return { url: signIn.href, verifier };
  }

  const { client, stored } = authClient();
  const { data, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
  });
  const verifier = stored.get(VERIFIER_KEY);
  if (error || !data.url || !verifier) return null;
  return { url: data.url, verifier };
}

// Trades Google's code for tokens. Only works with the verifier from the
// browser that started, so a code from someone else's sign-in is refused.
async function exchangeGoogleCode(
  google: { id: string; secret: string },
  code: string,
  verifier: string,
  redirectTo: string
): Promise<{ id_token: string; access_token: string } | null> {
  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: google.id,
        client_secret: google.secret,
        code,
        code_verifier: verifier,
        grant_type: "authorization_code",
        redirect_uri: redirectTo,
      }),
      cache: "no-store",
    });
    const body = await res.json();
    if (res.ok && body.id_token) return body;
    console.error("Google sign-in failed:", body.error, body.error_description);
  } catch (e) {
    console.error("Google sign-in failed:", e);
  }
  return null;
}

// redirectTo must be the same address the sign-in started with.
export async function finishGoogleSignIn(code: string, verifier: string, redirectTo: string) {
  const { client } = authClient({ [VERIFIER_KEY]: verifier });
  const google = googleClient();
  let result;
  if (google) {
    const tokens = await exchangeGoogleCode(google, code, verifier, redirectTo);
    if (!tokens) return null;
    // Supabase checks Google's signature and finds or creates the same user.
    result = await client.auth.signInWithIdToken({
      provider: "google",
      token: tokens.id_token,
      access_token: tokens.access_token,
    });
  } else {
    result = await client.auth.exchangeCodeForSession(code);
  }
  const { data, error } = result;
  if (error) console.error("Supabase sign-in failed:", error.message);
  if (error || !data.user) return null;
  const fullName = data.user.user_metadata?.full_name || data.user.user_metadata?.name;
  return { authUserId: data.user.id, firstName: String(fullName || "Player").trim().split(/\s+/)[0] };
}

// Personal links: only a hash is stored, so the database can't be used to
// recover a working link.
export function newToken() {
  const token = randomBytes(24).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
