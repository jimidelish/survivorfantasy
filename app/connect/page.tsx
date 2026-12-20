"use client";

import { useEffect, useState } from "react";
import GoogleButton from "@/components/GoogleButton";

// A personal link: /connect#<token>. Lets an existing player connect their
// Google account or set their own password — see
// app/api/admin/player-links/route.ts and app/api/player-password/route.ts.
export default function ConnectPage() {
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setToken(window.location.hash.slice(1)), []);

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    if (password !== repeat) {
      setError("Those passwords don't match.");
      return;
    }
    setBusy(true);
    setError("");
    const res = await fetch("/api/player-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password }),
    }).catch(() => null);
    if (res?.ok) {
      window.location.replace("/login?signed_in=1"); // finishes signing in
      return;
    }
    const data = await res?.json().catch(() => null);
    setError(data?.error || "Something went wrong. Try again.");
    setBusy(false);
  }

  if (token === null) return null;
  const input =
    "w-full rounded-md border border-surface2 bg-surface px-4 py-3 text-parchment placeholder:text-muted focus:border-gold";
  return (
    <div className="mx-auto max-w-md">
      <h1 className="font-display text-3xl font-semibold">Set up your sign-in</h1>
      {token ? (
        <>
          <p className="mt-2 text-sm text-muted">
            Connect Google or choose a password. Your picks, scores and votes stay with you, and
            from then on nobody can sign in as you without it.
          </p>
          <div className="mt-6">
            <GoogleButton link={token} />
          </div>
          <div className="mt-8 rope-divider" />
          <form onSubmit={savePassword} className="mt-6 space-y-3">
            <h2 className="font-display text-xl">Or use a password</h2>
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-label="New password"
              placeholder="New password (at least 8 characters)"
              className={input}
            />
            <input
              type="password"
              autoComplete="new-password"
              required
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
              aria-label="Repeat password"
              placeholder="Repeat password"
              className={input}
            />
            {error && <p className="text-sm text-ember">{error}</p>}
            <button
              type="submit"
              disabled={busy || !password || !repeat}
              className="rounded-md border border-gold/50 px-5 py-3 text-sm text-gold hover:bg-gold/10 disabled:opacity-40"
            >
              {busy ? "Saving…" : "Save password and sign in"}
            </button>
          </form>
        </>
      ) : (
        <p className="mt-2 text-sm text-muted">
          This link is incomplete. Copy the whole link you were sent, or ask for a new one.
        </p>
      )}
    </div>
  );
}
