"use client";

import { useState } from "react";
import { AppUser } from "@/lib/types";
import { storeUser } from "@/lib/currentUser";
import { switchGame, useGames } from "@/lib/useGames";

// The signed-in half of the login page: your name and your games.
export default function AccountPanel({
  user,
  onChange,
}: {
  user: AppUser;
  onChange: (user: AppUser) => void;
}) {
  const games = useGames(user);
  const [name, setName] = useState(user.name);
  const [message, setMessage] = useState("");

  async function rename(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/session", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error);
      return;
    }
    storeUser(data.user);
    setName(data.user.name);
    setMessage("Name saved.");
    onChange(data.user);
  }

  async function leave(id: string, gameName: string) {
    if (
      !window.confirm(
        `Leave ${gameName}? Your scores so far stay on the board. Once the season has started, only an admin can add you back.`
      )
    )
      return;
    const res = await fetch("/api/games/leave", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ game_id: id }),
    });
    if (res.ok) window.location.reload();
    else setMessage((await res.json()).error);
  }

  return (
    <div className="mt-8">
      <form onSubmit={rename}>
        <label htmlFor="player-name" className="text-sm text-muted">
          Your name in standings
        </label>
        <div className="mt-2 flex gap-2">
          <input
            id="player-name"
            value={name}
            maxLength={30}
            onChange={(e) => setName(e.target.value)}
            className="min-w-0 flex-1 rounded-md border border-surface2 bg-surface px-4 py-2"
          />
          <button
            type="submit"
            disabled={!name.trim() || name.trim() === user.name}
            className="rounded-md bg-ember px-4 py-2 text-sm font-medium text-jungle hover:opacity-90 disabled:opacity-40"
          >
            Save
          </button>
        </div>
        <p role="status" className="mt-2 text-sm text-gold">
          {message}
        </p>
      </form>

      <h2 className="mt-6 font-display text-xl font-semibold">Your games</h2>
      {games?.games.length === 0 && (
        <p className="mt-2 text-sm text-muted">
          You&apos;re not in a game this season. Open the join link an admin sent you.
        </p>
      )}
      <ul className="mt-2 divide-y divide-surface2">
        {games?.games.map((g) => (
          <li key={g.id} className="flex items-center justify-between gap-3 py-3">
            <span>
              {g.name}
              {g.id === games.current?.id && <span className="ml-2 text-xs text-gold">viewing</span>}
            </span>
            <span className="flex gap-2">
              {g.id !== games.current?.id && (
                <button
                  type="button"
                  onClick={() => switchGame(g.id)}
                  className="rounded-full border border-gold/50 px-3 py-1 text-xs text-gold hover:bg-gold/10"
                >
                  View
                </button>
              )}
              <button
                type="button"
                onClick={() => leave(g.id, g.name)}
                className="rounded-full border border-surface2 px-3 py-1 text-xs text-muted hover:border-gold/50"
              >
                Leave
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
