"use client";

import { useEffect, useState } from "react";
import StackedPointsChart from "@/components/StackedPointsChart";
import WatchButton from "@/components/WatchButton";
import { useWatchProgress } from "@/lib/useWatchProgress";
import { AppUser, LOCAL_STORAGE_KEY } from "@/lib/types";

interface EpisodeMeta {
  id: string;
  number: number;
  title: string | null;
  is_current?: boolean;
}
interface SeriesEntry {
  id: string;
  name: string;
  eliminated?: boolean;
  eliminatedEpisodeNumber?: number | null;
  points: Record<string, number>;
}
interface PointsResponse {
  episodes: EpisodeMeta[];
  series: SeriesEntry[];
}

export default function ScoresPage() {
  const [view, setView] = useState<"user" | "survivor">("user");
  const [scope, setScope] = useState<"overall" | "episode">("overall");
  const [selectedEpisodeId, setSelectedEpisodeId] = useState("");
  const [data, setData] = useState<PointsResponse>({ episodes: [], series: [] });
  const [loading, setLoading] = useState(true);

  // The winner-pick bonus only affects player totals (it's a per-user bet on
  // a survivor), not survivor totals, so this toggle is only shown/applied
  // in the "By player" view — see schema.sql's user_episode_points vs
  // _with_winner_pick views.
  const [withWinnerPick, setWithWinnerPick] = useState(true);

  // No signed-in user means no restriction, matching this page's
  // long-standing public access. Until we know how far a signed-in user has
  // watched, nothing is visible.
  const [user, setUser] = useState<AppUser | null>(null);
  const watch = useWatchProgress(user);

  useEffect(() => {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      try {
        setUser(JSON.parse(raw));
      } catch {
        // ignore malformed storage
      }
    }
  }, []);

  function episodeVisible(number: number) {
    return !user || number <= (watch.progress?.watchedThrough ?? 0);
  }

  useEffect(() => {
    setLoading(true);
    fetch(`/api/points?by=${view}&with_winner_pick=${withWinnerPick}`)
      .then((r) => (r.ok ? r.json() : { episodes: [], series: [] }))
      .then((result: PointsResponse) => {
        setData(result);
        setSelectedEpisodeId((prev) => {
          if (prev && result.episodes.some((ep) => ep.id === prev)) return prev;
          const active = result.episodes.find((ep) => ep.is_current);
          return active?.id || result.episodes[result.episodes.length - 1]?.id || "";
        });
      })
      .finally(() => setLoading(false));
  }, [view, withWinnerPick]);

  const visibleEpisodes = data.episodes.filter((ep) => episodeVisible(ep.number));
  const visibleEpisodeIds = new Set(visibleEpisodes.map((ep) => ep.id));

  const totals = data.series
    .map((s) => {
      // Spoiler-safe elimination display — only shown once that episode is
      // itself visible, same rule as everything else on this page.
      const eliminatedVisible =
        s.eliminatedEpisodeNumber != null && episodeVisible(s.eliminatedEpisodeNumber);
      return {
        ...s,
        eliminated: eliminatedVisible,
        eliminatedEpisodeNumber: eliminatedVisible ? s.eliminatedEpisodeNumber : null,
        total:
          scope === "episode" && visibleEpisodeIds.has(selectedEpisodeId)
            ? s.points[selectedEpisodeId] || 0
            : visibleEpisodes.reduce((sum, ep) => sum + (s.points[ep.id] || 0), 0),
      };
    })
    .sort((a, b) => b.total - a.total);

  // Active-state styling uses parchment rather than the app's usual ember
  // accent specifically on this page — ember is also episode 1's bar color
  // in the chart below, so an ember-highlighted button next to an
  // ember-colored bar read as the same thing.
  function pillClass(active: boolean) {
    return `rounded-full px-4 py-1.5 text-sm ${
      active
        ? "bg-parchment text-jungle"
        : "border border-surface2 text-parchment hover:border-gold/50"
    }`;
  }

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">Scores</h1>
      <p className="mt-2 text-sm text-muted">
        {scope === "overall"
          ? "Full episode-by-episode breakdown — each bar is stacked by episode, so you can see both the season total and how it was built up week to week."
          : "Scores for a single episode."}
      </p>
      {user && (watch.progress?.nextEpisode || watch.error) && (
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <p className="text-sm text-gold">
            {watch.progress?.watchedThrough
              ? `Showing through Episode ${watch.progress.watchedThrough}.`
              : "Scores stay hidden until you've watched Episode 1."}
          </p>
          <WatchButton watch={watch} />
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs uppercase tracking-wide text-muted">View:</span>
          <button onClick={() => setView("user")} className={pillClass(view === "user")}>
            By player
          </button>
          <button onClick={() => setView("survivor")} className={pillClass(view === "survivor")}>
            By survivor
          </button>
        </div>

        {view === "user" && (
          <label className="ml-auto flex items-center gap-2 text-xs text-muted">
            <span>Winner Picks Count?</span>
            <button
              type="button"
              role="switch"
              aria-checked={withWinnerPick}
              onClick={() => setWithWinnerPick((v) => !v)}
              className={`relative h-5 w-9 shrink-0 rounded-full border border-surface2 transition-colors ${
                withWinnerPick ? "bg-gold" : "bg-surface2"
              }`}
            >
              <span
                className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-parchment shadow transition-transform ${
                  withWinnerPick ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </button>
          </label>
        )}
      </div>

      {loading ? (
        <p className="mt-8 text-sm text-muted">Loading scores…</p>
      ) : (
        <>
          <StackedPointsChart
            episodes={visibleEpisodes}
            series={totals}
            emptyLabel={
              data.episodes.length > 0
                ? "Nothing to show until you've watched an episode."
                : view === "user" && !user
                  ? "Sign in to see your game's scores."
                  : "No scores to show yet this season."
            }
            activeEpisodeId={scope === "episode" ? selectedEpisodeId : null}
            onEpisodeToggle={(episodeId) => {
              if (scope === "episode" && selectedEpisodeId === episodeId) {
                setScope("overall");
              } else {
                setScope("episode");
                setSelectedEpisodeId(episodeId);
              }
            }}
          />

          <div className="mt-10 rope-divider" />

          <ul className="mt-6 divide-y divide-surface2">
            {totals.map((s) => (
              <li key={s.id} className="flex items-center justify-between py-3">
                <span className={s.eliminated ? "text-muted" : "text-parchment"}>
                  {s.name}
                  {s.eliminated && s.eliminatedEpisodeNumber && (
                    <span className="ml-2 text-xs text-rust">
                      Out Ep {s.eliminatedEpisodeNumber}
                    </span>
                  )}
                </span>
                <span className="font-display text-lg text-ember">{s.total}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
