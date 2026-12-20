"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import SurvivorAvatar from "@/components/SurvivorAvatar";
import { Episode } from "@/lib/types";

interface MyPick {
  survivor_id: string;
  multiplier: number;
  is_auto: boolean;
  survivors: { name: string; photo_url: string | null } | null;
}

// Home's answer to "do I need to do anything?": the active episode, whether
// picks are open, and the player's own picks for it.
export default function ThisWeek({
  gameId,
  watchedThrough,
}: {
  gameId: string;
  watchedThrough: number;
}) {
  const [episode, setEpisode] = useState<Episode | null>(null);
  const [picks, setPicks] = useState<MyPick[]>([]);
  const [needsWinner, setNeedsWinner] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let stale = false;
    async function load() {
      const get = async (url: string) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error();
        return res.json();
      };
      const episodes: Episode[] = await get("/api/episodes");
      const active = episodes.find((e) => e.is_current);
      const [mine, winner] = active
        ? await Promise.all([
            get(`/api/picks?episode_id=${active.id}`),
            get(`/api/winner-pick?episode_id=${active.id}`),
          ])
        : [[], null];
      if (stale) return;
      setEpisode(active ?? null);
      setPicks(mine);
      setNeedsWinner(!!winner?.weekly && !winner.survivor_id);
      setLoaded(true);
    }
    load().catch(() => {});
    return () => {
      stale = true;
    };
  }, [gameId]);

  if (!loaded || !episode) return null;
  const watched = episode.number <= watchedThrough;
  const open = !episode.locked && !watched;
  const auto = picks.some((p) => p.is_auto);

  let status: string;
  if (open) status = picks.length > 0 ? "Your picks are in." : "Picks are open. You haven't made yours yet.";
  else if (picks.length === 0) status = "Picks are closed. You didn't have any.";
  else if (watched) status = "This episode is done. Here's who you had.";
  else if (auto) status = "You missed the deadline, so these were picked for you.";
  else status = "Picks are locked. Good luck!";

  const urgent = open && picks.length === 0;
  return (
    <section
      className={`mt-6 rounded-md border bg-surface px-5 py-5 ${
        urgent ? "border-ember" : "border-surface2"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold">
            Episode {episode.number}
            {episode.title ? ` — ${episode.title}` : ""}
          </h2>
          <p className={`mt-1 text-sm ${urgent ? "text-parchment" : "text-muted"}`}>{status}</p>
          {open && needsWinner && (
            <p className="mt-1 text-sm text-gold">You still need a winner pick.</p>
          )}
        </div>
        {open ? (
          <Link
            href="/picks"
            className={
              urgent || needsWinner
                ? "rounded-md bg-ember px-5 py-2.5 font-medium text-jungle hover:opacity-90"
                : "rounded-md border border-gold/50 px-4 py-2 text-sm text-gold hover:bg-gold/10"
            }
          >
            {urgent ? "Make your picks" : needsWinner ? "Pick a winner" : "Change picks"}
          </Link>
        ) : auto && !watched ? (
          <Link href="/picks" className="text-sm text-gold underline hover:text-parchment">
            Change them with a late pass
          </Link>
        ) : null}
      </div>
      {picks.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-3">
          {[...picks]
            .sort((a, b) => b.multiplier - a.multiplier)
            .map((p) => (
              <li key={p.survivor_id} className="flex items-center gap-2 text-sm">
                <SurvivorAvatar
                  name={p.survivors?.name ?? ""}
                  photoUrl={p.survivors?.photo_url ?? null}
                  className="h-9 w-9 text-sm"
                />
                {p.survivors?.name}
                <span className="font-display text-ember">{p.multiplier}×</span>
              </li>
            ))}
        </ul>
      )}
    </section>
  );
}
