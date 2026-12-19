import { createHash, randomBytes } from "crypto";
import { createClient } from "@supabase/supabase-js";

// Google sign-in goes through Supabase Auth, only to learn which Google
// account someone has. After that the app uses its own session (lib/session.ts).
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
  const { client, stored } = authClient();
  const { data, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
  });
  const verifier = stored.get(VERIFIER_KEY);
  if (error || !data.url || !verifier) return null;
  return { url: data.url, verifier };
}

export async function finishGoogleSignIn(code: string, verifier: string) {
  const { client } = authClient({ [VERIFIER_KEY]: verifier });
  const { data, error } = await client.auth.exchangeCodeForSession(code);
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
