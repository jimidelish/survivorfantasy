"use client";

import { useEffect, useState } from "react";
import { AppUser, GameMembership } from "./types";
import { confirmLeave } from "./unsavedChanges";

export interface MyGames {
  games: GameMembership[];
  current: GameMembership | null;
}

// The signed-in user's games this season. Null while loading or signed out.
export function useGames(user: AppUser | null): MyGames | null {
  const [games, setGames] = useState<MyGames | null>(null);
  const userId = user?.id;

  useEffect(() => {
    setGames(null);
    if (!userId) return;
    let stale = false;
    fetch("/api/games")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data) => !stale && setGames(data))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [userId]);

  return games;
}

// Reloads, so every page picks up the other game's data.
export async function switchGame(gameId: string) {
  if (!confirmLeave()) return;
  const res = await fetch("/api/games", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ game_id: gameId }),
  });
  if (res.ok) window.location.reload();
}
