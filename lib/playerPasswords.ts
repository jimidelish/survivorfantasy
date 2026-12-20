import { randomBytes, scrypt, timingSafeEqual } from "crypto";
import { promisify } from "util";
import supabaseAdmin from "./supabaseAdmin";

// Passwords players choose for themselves through a personal link, for those
// who don't want to connect Google. Separate from the shared admin password.
export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 200;
const MAX_ATTEMPTS = 10;
const LOCK_MINUTES = 15;

const derive = promisify(scrypt) as (password: string, salt: string, length: number) => Promise<Buffer>;

async function hashPassword(password: string, salt = randomBytes(16).toString("hex")) {
  return `${salt}:${(await derive(password, salt, 64)).toString("hex")}`;
}

export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return password.length > MAX_PASSWORD_LENGTH ? "That password is too long." : null;
}

// The stored hash, or null if they haven't set a password.
export async function getPasswordHash(userId: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from("player_passwords")
    .select("password_hash")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Couldn't check the password: ${error.message}`);
  return data?.password_hash ?? null;
}

export async function usersWithPasswords(): Promise<Set<string>> {
  const { data, error } = await supabaseAdmin.from("player_passwords").select("user_id");
  if (error) throw new Error(error.message);
  return new Set(data.map((p) => p.user_id as string));
}

// Replaces any earlier password, which also signs out its sessions. Returns
// the new hash.
export async function setPassword(userId: string, password: string): Promise<string> {
  const password_hash = await hashPassword(password);
  const { error } = await supabaseAdmin.from("player_passwords").upsert(
    {
      user_id: userId,
      password_hash,
      failed_attempts: 0,
      locked_until: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" }
  );
  if (error) throw new Error(error.message);
  return password_hash;
}

// Null when the password is right, otherwise what to tell them.
export async function checkPassword(
  userId: string,
  password: string
): Promise<{ error: string; status: number } | null> {
  const { data: stored, error } = await supabaseAdmin
    .from("player_passwords")
    .select("password_hash, failed_attempts, locked_until")
    .eq("user_id", userId)
    .single();
  if (error) return { error: "Couldn't check that password. Try again.", status: 500 };
  const tooMany = {
    error: `Too many wrong tries. Wait ${LOCK_MINUTES} minutes, or ask an admin for a new personal link.`,
    status: 429,
  };
  if (stored.locked_until && new Date(stored.locked_until).getTime() > Date.now()) return tooMany;

  // Counts the try before checking it, and only if no other try got in first,
  // so guesses sent all at once can't get past the limit.
  const attempts = stored.locked_until ? 1 : stored.failed_attempts + 1;
  const { data: counted } = await supabaseAdmin
    .from("player_passwords")
    .update({
      failed_attempts: attempts,
      locked_until:
        attempts >= MAX_ATTEMPTS ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null,
    })
    .eq("user_id", userId)
    .eq("password_hash", stored.password_hash)
    .eq("failed_attempts", stored.failed_attempts)
    .select("user_id")
    .maybeSingle();
  if (!counted) return { error: "Try again.", status: 429 };

  const given = password.length > MAX_PASSWORD_LENGTH ? "" : password;
  const actual = Buffer.from(await hashPassword(given, stored.password_hash.split(":")[0]));
  const expected = Buffer.from(stored.password_hash);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return attempts >= MAX_ATTEMPTS ? tooMany : { error: "Incorrect password.", status: 401 };
  }
  await supabaseAdmin
    .from("player_passwords")
    .update({ failed_attempts: 0, locked_until: null })
    .eq("user_id", userId);
  return null;
}
