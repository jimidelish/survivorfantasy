"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AppUser, LeaderboardRow, LOCAL_STORAGE_KEY, Season } from "@/lib/types";
import { useGames } from "@/lib/useGames";
import { useWatchProgress } from "@/lib/useWatchProgress";
import SurvivorAvatar from "@/components/SurvivorAvatar";
import ThisWeek from "@/components/ThisWeek";
import WatchLink from "@/components/WatchLink";

interface WinnerPickRow {
  user_id: string;
  user_name: string;
  survivor_name: string;
  photo_url: string | null;
}

interface WinnerPicks {
  weekly: boolean;
  episode_number: number | null; // null for season-long picks
  picks: WinnerPickRow[];
}

export default function HomePage() {
  const [season, setSeason] = useState<Season | null>(null);
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [winnerPicks, setWinnerPicks] = useState<WinnerPicks | null>(null);

  // Standings belong to a game, so signed-out visitors are asked to sign in.
  // Everything waits until we know how far they've watched, rather than
  // briefly showing too much.
  const [user, setUser] = useState<AppUser | null>(null);
  const [userChecked, setUserChecked] = useState(false);
  const watch = useWatchProgress(user);
  const games = useGames(user);
  const gameId = games?.current?.id ?? null;
  const watchedThrough = watch.progress?.watchedThrough ?? null;
  const nextEpisode = watch.progress?.nextEpisode ?? null;

  useEffect(() => {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      try {
        setUser(JSON.parse(raw));
      } catch {
        // ignore malformed storage
      }
    }
    setUserChecked(true);
  }, []);

  useEffect(() => {
    fetch("/api/seasons/current")
      .then((r) => (r.ok ? r.json() : null))
      .then(setSeason)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!gameId || watchedThrough === null) return;
    setLoading(true);
    fetch(`/api/standings?max_episode_number=${watchedThrough}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setRows)
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
    fetch("/api/winner-pick/all")
      .then((r) => (r.ok ? r.json() : null))
      .then(setWinnerPicks)
      .catch(() => {});
  }, [gameId, watchedThrough]);

  // Where everyone stood before the latest episode, for the arrows.
  const ranksBefore = new Map(
    [...rows]
      .sort((a, b) => b.total_points - b.last_points - (a.total_points - a.last_points))
      .map((r, i) => [r.user_id, i])
  );
  const showMoves = (watchedThrough ?? 0) > 1;

  if (!userChecked) return null;
  return (
    <div>
      <p className="text-sm text-gold">
        {season ? `Season ${season.number}${season.name ? ` — ${season.name}` : ""}` : "Welcome"}
        {games && games.games.length > 1 && ` · ${games.current?.name}`}
      </p>
      {user ? (
        <h1 className="mt-1 font-display text-3xl font-semibold">Hi, {user.name}</h1>
      ) : (
        <>
          <h1 className="mt-2 font-display text-4xl font-semibold leading-tight sm:text-5xl">
            Outwit, outplay, out-draft.
          </h1>
          <p className="mt-4 max-w-lg text-muted">
            Pick survivors each week, split your multipliers between them, and score when they cry,
            win, scheme or fall over. Nothing on this page spoils an episode.
          </p>
          <p className="mt-8">
            <Link
              href="/login"
              className="rounded-md bg-ember px-5 py-3 font-medium text-jungle hover:opacity-90"
            >
              Sign in to see your game
            </Link>
          </p>
        </>
      )}
      {games && !gameId && (
        <p className="mt-10 text-sm text-gold">
          You&apos;re not in a game this season. Open the join link an admin sent you.
        </p>
      )}

      {gameId && (
        <>
          {watchedThrough !== null && <ThisWeek gameId={gameId} watchedThrough={watchedThrough} />}
          <div className="mt-10 grid gap-x-10 gap-y-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <section>
              <h2 className="font-display text-2xl font-semibold">Season standings</h2>
              {watch.progress && (
                <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-muted">
                  {watchedThrough ? (
                    <span>
                      Through Episode {watchedThrough}
                      {!nextEpisode && (
                        <button
                          type="button"
                          onClick={watch.undo}
                          disabled={watch.saving}
                          className="ml-3 underline hover:text-parchment"
                        >
                          Hide Episode {watchedThrough}
                        </button>
                      )}
                    </span>
                  ) : null}
                  <WatchLink watch={watch} />
                </p>
              )}
              <div className="mt-4 rope-divider" />

              {loading ? (
                <p className="mt-6 text-sm text-muted">Tallying votes…</p>
              ) : rows.length === 0 ? (
                <p className="mt-6 text-sm text-muted">
                  No scores yet. Once events are logged for an episode, standings will show up here.
                </p>
              ) : (
                <ol className="mt-4 space-y-1">
                  {rows.map((row, i) => {
                    const moved = (ranksBefore.get(row.user_id) ?? i) - i;
                    return (
                      <li
                        key={row.user_id}
                        className={`flex items-center gap-4 rounded-md px-3 py-2.5 ${
                          row.user_id === user?.id ? "bg-surface" : ""
                        }`}
                      >
                        <span
                          className={`w-6 text-right font-display text-2xl font-semibold ${
                            i === 0 ? "text-gold" : "text-muted"
                          }`}
                        >
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-lg">
                          {row.name}
                          {showMoves && moved !== 0 && (
                            <span
                              className={`ml-2 text-xs ${moved > 0 ? "text-green-400" : "text-red-400"}`}
                              title={`${moved > 0 ? "Up" : "Down"} ${Math.abs(moved)} since the episode before`}
                            >
                              {moved > 0 ? "▲" : "▼"}
                              {Math.abs(moved)}
                            </span>
                          )}
                          {row.left && <span className="ml-2 text-xs text-muted">left the game</span>}
                        </span>
                        <span className="text-right">
                          <span className="block font-display text-xl text-ember">
                            {row.total_points}
                          </span>
                          {showMoves && (
                            <span className="block text-xs text-muted">
                              {row.last_points >= 0 ? "+" : ""}
                              {row.last_points} in Ep {watchedThrough}
                            </span>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
              {rows.length > 0 && (
                <p className="mt-4 flex gap-4 text-sm">
                  <Link href="/scores" className="text-gold underline hover:text-parchment">
                    Episode by episode
                  </Link>
                  <Link href="/stats" className="text-gold underline hover:text-parchment">
                    Season stats
                  </Link>
                </p>
              )}
            </section>

            {winnerPicks && (
              <section>
                <h2 className="font-display text-2xl font-semibold">Winner picks</h2>
                {winnerPicks.episode_number && (
                  <p className="mt-1 text-sm text-muted">Episode {winnerPicks.episode_number}</p>
                )}
                <div className="mt-4 rope-divider" />
                {winnerPicks.picks.length === 0 ? (
                  <p className="mt-6 text-sm text-muted">
                    {winnerPicks.weekly
                      ? "Everyone's picks show up here once the episode locks."
                      : "No one has made a winner pick."}
                  </p>
                ) : (
                  <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
                    {winnerPicks.picks.map((p) => (
                      <li
                        key={p.user_id}
                        className="flex items-center gap-3 rounded-md border border-surface2 bg-surface px-3 py-2"
                      >
                        <SurvivorAvatar
                          name={p.survivor_name}
                          photoUrl={p.photo_url}
                          className="h-10 w-10"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-parchment">{p.user_name}</p>
                          <p className="truncate font-display text-lg text-gold">{p.survivor_name}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        </>
      )}
    </div>
  );
}
