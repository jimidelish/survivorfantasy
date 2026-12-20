"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppUser } from "@/lib/types";
import { storeUser } from "@/lib/currentUser";
import AccountPanel from "@/components/AccountPanel";
import GoogleButton from "@/components/GoogleButton";

type ListedPlayer = Pick<AppUser, "id" | "name" | "is_admin"> & { has_password: boolean };

const ERRORS: Record<string, string> = {
  signed_out: "Please sign in again.",
  expired: "That took too long. Try signing in again.",
  google: "Google sign-in didn't finish. Try again.",
  unknown:
    "That Google account isn't connected to a player yet. Ask an admin for your personal link, or for a link to join a game.",
  bad_link: "That personal link has already been used or replaced. Ask an admin for a new one.",
  join_closed: "That join link has closed. Ask an admin to add you.",
  already_connected: "That Google account is already connected to another player.",
};

export default function LoginPage() {
  const router = useRouter();
  const [current, setCurrent] = useState<AppUser | null>(null);
  const [players, setPlayers] = useState<ListedPlayer[]>([]);
  const [google, setGoogle] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<ListedPlayer | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNotice(ERRORS[params.get("error") ?? ""] ?? "");
    Promise.all(
      ["/api/session", "/api/users", "/api/auth/google"].map((url) =>
        fetch(url).then((r) => (r.ok ? r.json() : Promise.reject()))
      )
    )
      .then(([session, list, auth]) => {
        if (session.user && params.has("signed_in")) {
          finish(session.user);
          return;
        }
        setCurrent(session.user);
        setPlayers(list);
        setGoogle(auth.enabled);
        setLoading(false);
      })
      .catch(() => {
        setError("Couldn't load sign-in. Refresh to try again.");
        setLoading(false);
      });
    // Only once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function finish(user: AppUser) {
    storeUser(user);
    router.replace("/");
  }

  async function signIn(player: ListedPlayer, password?: string) {
    setBusy(true);
    setError("");
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: player.id, password }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setError(data?.error || "Something went wrong. Try again.");
      return;
    }
    finish(data.user);
  }

  function pick(player: ListedPlayer) {
    setError("");
    if (player.is_admin || player.has_password) {
      setPending(player);
      setPassword("");
    } else {
      signIn(player);
    }
  }

  async function signOut() {
    const res = await fetch("/api/session", { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      setError("Couldn't sign you out. Try again.");
      return;
    }
    storeUser(null);
    setCurrent(null);
  }

  if (loading) return <p className="text-sm text-muted">Loading…</p>;

  return (
    <div className="mx-auto max-w-md">
      <h1 className="font-display text-3xl font-semibold">
        {current ? `Signed in as ${current.name}` : "Sign in"}
      </h1>
      {current && (
        <button
          type="button"
          onClick={signOut}
          className="mt-4 rounded-md border border-surface2 px-4 py-2 text-sm text-muted hover:border-gold/50"
        >
          Sign out
        </button>
      )}
      {notice && <p className="mt-4 text-sm text-gold">{notice}</p>}
      {error && <p className="mt-4 text-sm text-ember">{error}</p>}

      {current ? (
        <AccountPanel user={current} onChange={setCurrent} />
      ) : pending ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            signIn(pending, password);
          }}
          className="mt-6 space-y-3"
        >
          <p className="text-sm text-muted">
            {pending.has_password ? (
              <>
                Enter the password for <span className="text-gold">{pending.name}</span>. Forgot it?
                Ask an admin for a new personal link.
              </>
            ) : (
              <>
                <span className="text-gold">{pending.name}</span> is an admin account. Enter the
                admin password to continue.
              </>
            )}
          </p>
          {/* So password managers know whose password this is. */}
          <input type="text" autoComplete="username" value={pending.name} readOnly hidden />
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            aria-label="Password"
            placeholder="Password"
            className="w-full rounded-md border border-surface2 bg-surface px-4 py-3 text-parchment placeholder:text-muted focus:border-gold"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy || !password}
              className="rounded-md bg-ember px-5 py-3 font-medium text-jungle hover:opacity-90 disabled:opacity-40"
            >
              {busy ? "Checking…" : "Sign in"}
            </button>
            <button
              type="button"
              onClick={() => setPending(null)}
              className="rounded-md border border-surface2 px-5 py-3 text-sm text-muted hover:border-gold/50"
            >
              Back
            </button>
          </div>
        </form>
      ) : (
        <>
          {google && (
            <div className="mt-6">
              <GoogleButton />
            </div>
          )}
          {players.length > 0 && (
            <>
              {google && <div className="mt-8 rope-divider" />}
              <p className="mt-6 text-sm text-muted">
                {google
                  ? "Not using Google? Pick your name. An admin can send you a personal link to set a password or connect Google."
                  : "Pick your name."}
              </p>
              <ul className="mt-4 space-y-2">
                {players.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => pick(p)}
                      disabled={busy}
                      className="w-full rounded-md border border-surface2 bg-surface px-4 py-3 text-left text-parchment transition-colors hover:border-gold/60 disabled:opacity-40"
                    >
                      {p.name}
                      {p.is_admin && <span className="ml-2 text-xs text-gold">admin</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
