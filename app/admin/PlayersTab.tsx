"use client";

import { useEffect, useState } from "react";

interface Player {
  id: string;
  name: string;
  is_admin: boolean;
  connected: boolean;
}

// Who has connected Google, and personal links for those who haven't.
export default function PlayersTab() {
  const [players, setPlayers] = useState<Player[] | null>(null);
  const [link, setLink] = useState<{ player: Player; url: string; copied: boolean } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/admin/player-links")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setPlayers)
      .catch(() => setError("Couldn't load players. Refresh to try again."));
  }, []);

  async function makeLink(player: Player) {
    setError("");
    const res = await fetch("/api/admin/player-links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: player.id }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error);
      return;
    }
    const copied = await navigator.clipboard.writeText(data.url).then(
      () => true,
      () => false
    );
    setLink({ player, url: data.url, copied });
  }

  return (
    <div>
      <p className="text-sm text-muted">
        A personal link connects a player to their Google account and keeps their picks, scores and
        votes. Each link works once, and making a new one cancels the last. Only send a link to the
        person it&apos;s for.
      </p>
      {error && <p className="mt-4 text-sm text-ember">{error}</p>}
      {link && (
        <div className="mt-4 rounded-md border border-gold/40 bg-surface px-4 py-3">
          <p className="text-sm text-gold">
            {link.copied ? `Copied ${link.player.name}'s link.` : `Copy ${link.player.name}'s link:`}
          </p>
          <input
            readOnly
            aria-label={`Personal link for ${link.player.name}`}
            value={link.url}
            onFocus={(e) => e.target.select()}
            className="mt-2 w-full rounded-md border border-surface2 bg-jungle px-3 py-2 text-xs"
          />
        </div>
      )}
      <ul className="mt-6 divide-y divide-surface2">
        {players?.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 py-3">
            <span>
              {p.name}
              {p.is_admin && <span className="ml-2 text-xs text-gold">admin</span>}
            </span>
            {p.connected ? (
              <span className="text-xs text-muted">Google connected</span>
            ) : (
              <button
                type="button"
                onClick={() => makeLink(p)}
                className="rounded-full border border-gold/50 px-3 py-1 text-xs text-gold hover:bg-gold/10"
              >
                Copy personal link
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
