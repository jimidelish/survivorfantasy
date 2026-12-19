"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminGame } from "@/lib/types";
import WatchedPanel from "./WatchedPanel";

interface Player {
  id: string;
  name: string;
}

function joinUrl(game: AdminGame) {
  return `${window.location.origin}/join/${game.join_code}`;
}

// This season's games: create one, share its join link, manage who's in it.
export default function GamesTab() {
  const [games, setGames] = useState<AdminGame[] | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [newName, setNewName] = useState("");
  const [shared, setShared] = useState<{ id: string; copied: boolean } | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(() => {
    Promise.all(
      ["/api/admin/games", "/api/admin/player-links"].map((url) =>
        fetch(url).then((r) => (r.ok ? r.json() : Promise.reject()))
      )
    )
      .then(([g, p]) => {
        setGames(g);
        setPlayers(p);
      })
      .catch(() => setError("Couldn't load games. Refresh to try again."));
  }, []);
  useEffect(refresh, [refresh]);

  async function post(url: string, body: object, method = "POST") {
    setError("");
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) setError((await res.json()).error);
    refresh();
    return res.ok;
  }

  async function shareLink(game: AdminGame) {
    const copied = await navigator.clipboard.writeText(joinUrl(game)).then(
      () => true,
      () => false
    );
    setShared({ id: game.id, copied });
  }

  return (
    <div>
      <p className="text-sm text-muted">
        Every game shares the same cast, episodes, events and scoring. Picks and standings are
        separate. Join links stop working once Episode 1 locks; after that, add people here.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await post("/api/admin/games", { name: newName })) setNewName("");
        }}
        className="mt-4 flex gap-2"
      >
        <input
          aria-label="New game name"
          placeholder="New game name"
          maxLength={40}
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-surface2 bg-surface px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={!newName.trim()}
          className="rounded-md bg-ember px-4 py-2 text-sm font-medium text-jungle hover:opacity-90 disabled:opacity-40"
        >
          Create game
        </button>
      </form>
      {error && <p className="mt-4 text-sm text-ember">{error}</p>}
      {games?.length === 0 && <p className="mt-6 text-sm text-muted">No games yet this season.</p>}

      {games?.map((game) => {
        const members = game.members.filter((m) => !m.left);
        const others = players.filter((p) => !members.some((m) => m.user_id === p.id));
        const url = `/api/admin/games/${game.id}/members`;
        return (
          <section key={game.id} className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-xl font-semibold">
                {game.name}
                <button
                  type="button"
                  onClick={() => {
                    const name = window.prompt("Rename this game", game.name);
                    if (name?.trim()) post(`/api/admin/games/${game.id}`, { name }, "PATCH");
                  }}
                  className="ml-3 font-body text-xs font-normal text-muted underline hover:text-parchment"
                >
                  Rename
                </button>
              </h2>
              <button
                type="button"
                onClick={() => shareLink(game)}
                className="rounded-full border border-gold/50 px-3 py-1 text-xs text-gold hover:bg-gold/10"
              >
                {shared?.id === game.id && shared.copied ? "Copied" : "Copy join link"}
              </button>
            </div>
            {shared?.id === game.id && !shared.copied && (
              <p className="mt-2 break-all text-xs text-gold">{joinUrl(game)}</p>
            )}
            <div className="mt-3 rope-divider" />
            <WatchedPanel game={game} />
            <ul className="mt-2 divide-y divide-surface2">
              {members.map((m) => (
                <li key={m.user_id} className="flex items-center justify-between gap-3 py-2">
                  <span>{m.name}</span>
                  <span className="flex items-center gap-4">
                    <label className="flex items-center gap-2 text-xs text-muted">
                      <input
                        type="checkbox"
                        checked={m.is_handicap}
                        onChange={(e) =>
                          post(url, { user_id: m.user_id, is_handicap: e.target.checked })
                        }
                        className="accent-ember"
                      />
                      Sees picks early
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        window.confirm(`Remove ${m.name} from ${game.name}? Their scores stay.`) &&
                        post(url, { user_id: m.user_id, left: true })
                      }
                      className="text-xs text-rust hover:underline"
                    >
                      Remove
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            {others.length > 0 && (
              <select
                aria-label={`Add a player to ${game.name}`}
                value=""
                onChange={(e) => post(url, { user_id: e.target.value, left: false })}
                className="mt-3 rounded-md border border-surface2 bg-surface px-3 py-2 text-sm"
              >
                <option value="">Add a player…</option>
                {others.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </section>
        );
      })}
    </div>
  );
}
