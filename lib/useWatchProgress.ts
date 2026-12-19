"use client";

import { useCallback, useEffect, useState } from "react";
import { AppUser, WatchProgress } from "./types";

export interface Watch {
  // Null while loading (or signed out) — treat it as "nothing watched".
  progress: WatchProgress | null;
  saving: boolean;
  error: string | null;
  refresh: () => void;
  markWatched: () => void;
  undo: () => void;
}

// How far the signed-in user has watched, and the actions to change it.
export function useWatchProgress(user: AppUser | null): Watch {
  const [progress, setProgress] = useState<WatchProgress | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userId = user?.id;

  const refresh = useCallback(() => {
    if (!userId) return;
    fetch(`/api/watched?user_id=${userId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setProgress)
      .catch(() => {
        // Keep everything hidden rather than risk a spoiler.
        setProgress((prev) => prev ?? { watchedThrough: 0, nextEpisode: null });
        setError("Couldn't load how far you've watched. Refresh to try again.");
      });
  }, [userId]);

  useEffect(refresh, [refresh]);

  async function save(episodeNumber: number, watched: boolean) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/watched", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: userId, episode_number: episodeNumber, watched }),
      });
      if (!res.ok) throw new Error();
      setProgress(await res.json());
    } catch {
      setError("That didn't save. Try again.");
    }
    setSaving(false);
  }

  function markWatched() {
    const episode = progress?.nextEpisode;
    if (!episode) return;
    const ok = window.confirm(
      `Show results for Episode ${episode}? This reveals its events, scores and eliminations.`
    );
    if (ok) save(episode, true);
  }

  function undo() {
    if (progress?.watchedThrough) save(progress.watchedThrough, false);
  }

  return { progress, saving, error, refresh, markWatched, undo };
}
