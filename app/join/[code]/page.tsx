"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import GoogleButton from "@/components/GoogleButton";
import { AppUser } from "@/lib/types";

interface JoinInfo {
  name: string;
  season_number: number;
  open: boolean;
}

// A game's join link.
export default function JoinPage(props: { params: Promise<{ code: string }> }) {
  const params = use(props.params);
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      fetch(`/api/games/join?code=${encodeURIComponent(params.code)}`).then((r) => r.json()),
      fetch("/api/session").then((r) => r.json()),
    ])
      .then(([game, session]) => {
        if (game.error) setError(game.error);
        else setInfo(game);
        setUser(session.user);
      })
      .catch(() => setError("Couldn't load this link. Refresh to try again."))
      .finally(() => setLoading(false));
  }, [params.code]);

  async function join() {
    setBusy(true);
    const res = await fetch("/api/games/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: params.code }),
    });
    if (res.ok) {
      window.location.href = "/";
      return;
    }
    setError((await res.json()).error);
    setBusy(false);
  }

  if (loading) return <p className="text-sm text-muted">Loading…</p>;

  return (
    <div className="mx-auto max-w-md">
      <h1 className="font-display text-3xl font-semibold">
        {info ? `Join ${info.name}` : "Join a game"}
      </h1>
      {info && <p className="mt-2 text-sm text-gold">Season {info.season_number}</p>}
      {error && <p className="mt-4 text-sm text-ember">{error}</p>}
      {info && !info.open && (
        <p className="mt-4 text-sm text-muted">
          This season has started, so the link is closed. An admin can still add you.
        </p>
      )}
      {info?.open &&
        (user ? (
          <button
            type="button"
            onClick={join}
            disabled={busy}
            className="mt-6 w-full rounded-md bg-ember px-5 py-3 font-medium text-jungle hover:opacity-90 disabled:opacity-40"
          >
            {busy ? "Joining…" : `Join as ${user.name}`}
          </button>
        ) : (
          <div className="mt-6">
            <GoogleButton label="Join with Google" join={params.code} />
            <p className="mt-4 text-sm text-muted">
              Played here before?{" "}
              <Link href="/login" className="text-gold underline">
                Sign in as yourself
              </Link>{" "}
              first, then open this link again. Otherwise you&apos;ll start as a new player.
            </p>
          </div>
        ))}
    </div>
  );
}
