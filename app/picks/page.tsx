"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AppUser,
  Episode,
  Survivor,
  LOCAL_STORAGE_KEY,
  MAX_MULTIPLIER_PER_SURVIVOR,
  getAdvantageColor,
} from "@/lib/types";
import { useGames } from "@/lib/useGames";
import { useWatchProgress } from "@/lib/useWatchProgress";
import SurvivorAvatar from "@/components/SurvivorAvatar";
import { buildAutoPicks } from "@/lib/seasonRules";
import { confirmLeave, useUnsavedChanges } from "@/lib/unsavedChanges";
import WatchLink from "@/components/WatchLink";
import UserPicksList, { UserPicksGroup } from "@/components/UserPicksList";

interface Budget {
  base: number;
  bonus: number;
  budget: number;
  leaderPoints: number;
  userPoints: number;
  previousEpisodeNumber: number | null;
  latePassesLeft: number;
  canUseLatePass: boolean;
}

interface WinnerPick {
  weekly: boolean; // false = Season 51's season-long pick
  survivor_id: string | null;
  points?: number | null; // what this week's pick is worth if it's right
}

interface SurvivorStatsResponse {
  episodes: { id: string; number: number; title: string | null }[];
  series: {
    id: string;
    points: Record<string, number>;
    eliminated?: boolean;
    eliminatedEpisodeNumber?: number | null;
  }[];
}

export default function PicksPage() {
  const router = useRouter();
  const [user, setUser] = useState<AppUser | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [episodeId, setEpisodeId] = useState<string>("");
  const [survivors, setSurvivors] = useState<Survivor[]>([]);
  const [statsData, setStatsData] = useState<SurvivorStatsResponse>({ episodes: [], series: [] });
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [savedPicks, setSavedPicks] = useState<Record<string, number>>({});
  const [budget, setBudget] = useState<Budget | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [winnerPick, setWinnerPick] = useState<WinnerPick | null>(null);
  const [winnerPickDraft, setWinnerPickDraft] = useState<string>("");
  const [savingWinnerPick, setSavingWinnerPick] = useState(false);
  const [winnerPickError, setWinnerPickError] = useState<string | null>(null);
  const winnerPickSurvivorId = winnerPick?.survivor_id ?? null;

  // These picks were made for this player because they missed the deadline.
  const [autoPicked, setAutoPicked] = useState(false);
  // Replacing them with a late pass: editing is open until they save.
  const [lateMode, setLateMode] = useState(false);

  const [sortBy, setSortBy] = useState<"alphabetical" | "average" | "total">("alphabetical");

  const watch = useWatchProgress(user);
  const games = useGames(user);
  const game = games?.current ?? null;
  const currentEpisode = episodes.find((e) => e.id === episodeId);
  // Everything about survivors on this page is shown as of this episode: the
  // one before the episode being picked, or earlier if this user hasn't
  // watched that far. Null until we know.
  const asOfEpisode =
    loading || !watch.progress
      ? null
      : Math.min(watch.progress.watchedThrough, (currentEpisode?.number ?? Infinity) - 1);
  const [survivorsLoaded, setSurvivorsLoaded] = useState(false);

  const [allPicks, setAllPicks] = useState<UserPicksGroup[]>([]);

  // Colors for custom advantage types (anything beyond the 9 built-ins) —
  // see lib/types.ts's getAdvantageColor, which falls back to a neutral
  // color when a type isn't found here either.
  const [customAdvantageColors, setCustomAdvantageColors] = useState<Record<string, string>>({});

  useEffect(() => {
    fetch("/api/advantage-types")
      .then((r) => r.json())
      .then((types: { name: string; color: string }[]) => {
        setCustomAdvantageColors(Object.fromEntries(types.map((t) => [t.name, t.color])));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      router.push("/login");
      return;
    }
    setUser(JSON.parse(raw));
  }, [router]);

  useEffect(() => {
    if (!game || !episodeId) return;
    let stale = false;
    setWinnerPickError(null);
    fetch(`/api/winner-pick?episode_id=${episodeId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data: WinnerPick) => {
        if (stale) return;
        setWinnerPick(data);
        setWinnerPickDraft(data.survivor_id ?? "");
      })
      .catch(() => !stale && setWinnerPickError("Couldn't load your winner pick."));
    return () => {
      stale = true;
    };
  }, [game, episodeId]);

  async function saveWinnerPick() {
    if (!user || !winnerPickDraft) return;
    setSavingWinnerPick(true);
    setWinnerPickError(null);
    const res = await fetch("/api/winner-pick", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ episode_id: episodeId, survivor_id: winnerPickDraft }),
    });
    const data = await res.json();
    setSavingWinnerPick(false);
    if (!res.ok) {
      setWinnerPickError(data.error || "Something went wrong.");
      return;
    }
    setWinnerPick((prev) => prev && { ...prev, survivor_id: data.survivor_id });
  }

  useEffect(() => {
    Promise.all([
      fetch("/api/episodes").then((r) => r.json()),
      fetch("/api/points?by=survivor").then((r) => r.json()),
    ]).then(([eps, stats]) => {
      setEpisodes(eps);
      setStatsData(stats);
      const activeEpisode = eps.find((e: Episode) => e.is_current) || eps.find((e: Episode) => !e.locked);
      setEpisodeId(activeEpisode ? activeEpisode.id : eps[eps.length - 1]?.id || "");
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    if (asOfEpisode === null) return;
    let stale = false;
    fetch(`/api/survivors?through_episode=${asOfEpisode}`)
      .then((r) => r.json())
      .then((survs) => {
        if (stale) return;
        setSurvivors(survs);
        setSurvivorsLoaded(true);
      });
    return () => {
      stale = true;
    };
  }, [asOfEpisode]);

  useEffect(() => {
    if (!game || !episodeId) return;
    let stale = false;
    setLateMode(false);
    setMessage(null);
    setError(null);
    fetch(`/api/picks?episode_id=${episodeId}`)
      .then((r) => r.json())
      .then((data: { survivor_id: string; multiplier: number; is_auto: boolean }[]) => {
        if (stale) return;
        const next: Record<string, number> = {};
        for (const p of data) next[p.survivor_id] = p.multiplier;
        setPicks(next);
        setSavedPicks(next);
        setAutoPicked(data.some((p) => p.is_auto));
      });
    fetch(`/api/picks/budget?episode_id=${episodeId}`)
      .then((r) => r.json())
      .then((data) => !stale && setBudget(data));
    return () => {
      stale = true;
    };
  }, [game, episodeId]);

  // Handicap-only: lets a struggling player see everyone else's picks for
  // the episode before locking in their own, as an opt-in disadvantage
  // offset — see is_handicap in schema.sql.
  useEffect(() => {
    if (!game?.is_handicap || !episodeId) {
      setAllPicks([]);
      return;
    }
    fetch(`/api/picks/all?episode_id=${episodeId}`)
      .then((r) => r.json())
      .then(setAllPicks);
  }, [game, episodeId]);

  const picksLocked =
    !lateMode &&
    !!currentEpisode &&
    (currentEpisode.locked || currentEpisode.number <= (watch.progress?.watchedThrough ?? 0));

  // A survivor's points and per-episode average through asOfEpisode, and
  // whether they were out by then. Falls back to the eliminated flag when we
  // don't know which episode it happened in (e.g. a manual toggle).
  const survivorStats = useMemo(() => {
    const stats = new Map<
      string,
      { total: number; average: number; playedCount: number; eliminated: boolean }
    >();
    if (asOfEpisode === null) return stats;
    const priorEpisodes = statsData.episodes.filter((e) => e.number <= asOfEpisode);
    for (const s of statsData.series) {
      let total = 0;
      for (const ep of priorEpisodes) total += s.points[ep.id] || 0;
      const playedCount = priorEpisodes.length;
      const eliminated =
        s.eliminatedEpisodeNumber != null
          ? s.eliminatedEpisodeNumber <= asOfEpisode
          : !!s.eliminated;
      stats.set(s.id, {
        total,
        average: playedCount > 0 ? total / playedCount : 0,
        playedCount,
        eliminated,
      });
    }
    return stats;
  }, [statsData, asOfEpisode]);

  // Groups survivors before applying the chosen sort within each group —
  // active survivors first, then the host (who has no stats to rank by),
  // then eliminated survivors last, matching the ordering rule set when
  // the host was added to the roster. "Eliminated" here is spoiler-safe —
  // see survivorStats above.
  function groupRank(s: Survivor) {
    if (survivorStats.get(s.id)?.eliminated) return 2;
    if (s.is_host) return 1;
    return 0;
  }

  const sortedSurvivors = useMemo(() => {
    const arr = [...survivors];
    arr.sort((a, b) => {
      const rankDiff = groupRank(a) - groupRank(b);
      if (rankDiff !== 0) return rankDiff;
      if (sortBy === "alphabetical") return a.name.localeCompare(b.name);
      const statsA = survivorStats.get(a.id);
      const statsB = survivorStats.get(b.id);
      const valA = sortBy === "average" ? statsA?.average ?? 0 : statsA?.total ?? 0;
      const valB = sortBy === "average" ? statsB?.average ?? 0 : statsB?.total ?? 0;
      if (valB !== valA) return valB - valA;
      return a.name.localeCompare(b.name);
    });
    return arr;
  }, [survivors, survivorStats, sortBy]);

  const winnerPickOptions = useMemo(
    () =>
      survivors.filter(
        (s) => (!s.eliminated && !s.is_host) || s.id === winnerPickSurvivorId
      ),
    [survivors, winnerPickSurvivorId]
  );

  const winnerPickLocked = !winnerPick?.weekly || picksLocked;
  const winnerPickSurvivor = survivors.find((s) => s.id === winnerPickSurvivorId);
  const winnerPickDraftSurvivor = survivors.find((s) => s.id === winnerPickDraft);

  // Other players' picks for the currently selected episode (self excluded)
  // — only populated when the signed-in user is a handicap account.
  const otherUserPicks = useMemo(
    () => allPicks.filter((g) => g.user_id !== user?.id),
    [allPicks, user]
  );

  // survivor id -> who else picked them, for the per-card indicator.
  const otherPicksBySurvivor = useMemo(() => {
    const map = new Map<string, { user_name: string; multiplier: number }[]>();
    for (const group of otherUserPicks) {
      for (const p of group.picks) {
        const list = map.get(p.survivor_id) || [];
        list.push({ user_name: group.user_name, multiplier: p.multiplier });
        map.set(p.survivor_id, list);
      }
    }
    return map;
  }, [otherUserPicks]);

  const totalUsed = useMemo(
    () => Object.values(picks).reduce((sum, m) => sum + m, 0),
    [picks]
  );
  const remaining = budget ? budget.budget - totalUsed : 0;

  const isDirty = useMemo(() => {
    const keys = Object.keys(picks);
    const savedKeys = Object.keys(savedPicks);
    if (keys.length !== savedKeys.length) return true;
    return keys.some((id) => picks[id] !== savedPicks[id]);
  }, [picks, savedPicks]);

  // Only counts what can still be saved.
  const winnerPickDirty =
    !winnerPickLocked && !!winnerPickDraft && winnerPickDraft !== (winnerPickSurvivorId ?? "");
  useUnsavedChanges((isDirty && !picksLocked) || winnerPickDirty);

  const previousEpisode = [...episodes]
    .reverse()
    .find((e) => currentEpisode && e.number < currentEpisode.number);

  // Leaves out anyone the player knows is gone, and trims to this week's
  // budget if it shrank, the same way automatic picks do.
  async function copyLastWeek() {
    if (!previousEpisode || !budget) return;
    setMessage(null);
    setError(null);
    const res = await fetch(`/api/picks?episode_id=${previousEpisode.id}`).catch(() => null);
    if (!res?.ok) {
      setError("Couldn't load last week's picks. Try again.");
      return;
    }
    const last: { survivor_id: string; multiplier: number }[] = await res.json();
    if (last.length === 0) {
      setError(`You had no picks in Episode ${previousEpisode.number}.`);
      return;
    }
    const isOut = (id: string) => !!survivorStats.get(id)?.eliminated;
    const gone = last.filter((p) => isOut(p.survivor_id));
    const canKeep = new Set(survivors.map((s) => s.id).filter((id) => !isOut(id)));
    const kept = buildAutoPicks(last, canKeep, [], budget.budget);
    setPicks(Object.fromEntries(kept.map((p) => [p.survivor_id, p.multiplier])));
    const names = gone.map((p) => survivors.find((s) => s.id === p.survivor_id)?.name).join(", ");
    setMessage(
      `Copied from Episode ${previousEpisode.number}${names ? `, without ${names}` : ""}.`
    );
  }

  function adjust(survivorId: string, delta: number) {
    const current = picks[survivorId] || 0;
    const next = current + delta;
    if (next < 0 || next > MAX_MULTIPLIER_PER_SURVIVOR) return;
    if (delta > 0 && remaining <= 0) return;
    setMessage(null);
    setPicks((prev) => {
      const copy = { ...prev };
      if (next === 0) delete copy[survivorId];
      else copy[survivorId] = next;
      return copy;
    });
  }

  async function submit() {
    if (!user) return;
    if (
      lateMode &&
      !window.confirm("Use a late pass to save these picks? You can't change them again after this.")
    )
      return;
    setSaving(true);
    setMessage(null);
    setError(null);
    const body = {
      episode_id: episodeId,
      picks: Object.entries(picks).map(([survivor_id, multiplier]) => ({
        survivor_id,
        multiplier,
      })),
      ...(lateMode ? { late_pass: true, winner_survivor_id: winnerPickDraft || null } : {}),
    };
    const res = await fetch("/api/picks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error || "Something went wrong.");
      return;
    }
    setMessage("Picks saved.");
    setSavedPicks(picks);
    setAutoPicked(false);
    if (lateMode) {
      setLateMode(false);
      setWinnerPick((prev) => prev && { ...prev, survivor_id: winnerPickDraft || prev.survivor_id });
      setBudget(
        (prev) => prev && { ...prev, canUseLatePass: false, latePassesLeft: prev.latePassesLeft - 1 }
      );
    }
  }

  if (loading || !survivorsLoaded) return <p className="text-sm text-muted">Loading roster…</p>;
  if (!user) return null;
  if (games && !game) {
    return (
      <p className="text-sm text-muted">
        You&apos;re not in a game this season. Open the join link an admin sent you.
      </p>
    );
  }

  // Eliminated survivors are kept in the list (greyed out, sorted last) rather
  // than removed, so a player can still see who's out. `/api/survivors`
  // already orders eliminated last, so no re-sort is needed here.

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">Your picks</h1>
      {games && games.games.length > 1 && (
        <p className="mt-2 text-sm text-gold">For {game?.name}</p>
      )}
      <p className="mt-2 text-sm text-muted">
        Assign your multiplier budget across any number of survivors — up to{" "}
        {MAX_MULTIPLIER_PER_SURVIVOR}× on any one survivor.
      </p>

      <div className="mt-6 rounded-md border border-surface2 bg-surface px-5 py-4">
        <div className="flex items-center justify-between">
          <span className="font-display text-lg">Winner pick</span>
          {winnerPickLocked && (
            <span className="rounded-full bg-rust/20 px-3 py-1 text-xs text-rust">Locked</span>
          )}
        </div>
        <p className="mt-1 text-xs text-muted">
          {winnerPick?.weekly ? (
            <>
              Who do you think wins the whole season? If you&apos;re right, this week&apos;s pick is
              worth{" "}
              {winnerPick.points ? `${winnerPick.points} points` : "2 points for every survivor left"},
              added after the finale. Your pick carries over each week until you change it or
              they&apos;re voted out.
            </>
          ) : (
            "One survivor for the whole season, worth +1× their points every episode on top of your weekly picks."
          )}
        </p>
        {winnerPickLocked ? (
          <div className="mt-3 flex items-center gap-3">
            {winnerPickSurvivor && (
              <SurvivorAvatar
                name={winnerPickSurvivor.name}
                photoUrl={winnerPickSurvivor.photo_url}
                className="h-12 w-12"
              />
            )}
            <p className="text-sm text-parchment">
              {winnerPickSurvivor?.name || "No pick this week."}
            </p>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {winnerPickDraftSurvivor && (
              <SurvivorAvatar
                name={winnerPickDraftSurvivor.name}
                photoUrl={winnerPickDraftSurvivor.photo_url}
                className="h-12 w-12"
              />
            )}
            <select
              value={winnerPickDraft}
              onChange={(e) => setWinnerPickDraft(e.target.value)}
              className="rounded-md border border-surface2 bg-surface2 px-3 py-2 text-sm"
            >
              <option value="">No pick yet</option>
              {winnerPickOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.eliminated ? " (eliminated)" : ""}
                </option>
              ))}
            </select>
            {lateMode ? (
              <span className="text-xs text-muted">Saves with your picks.</span>
            ) : winnerPickDraft && winnerPickDraft !== (winnerPickSurvivorId || "") ? (
              <button
                type="button"
                onClick={saveWinnerPick}
                disabled={savingWinnerPick}
                className="rounded-md bg-ember px-4 py-2 text-sm font-medium text-jungle hover:opacity-90 disabled:opacity-40"
              >
                {savingWinnerPick ? "Saving…" : "Save"}
              </button>
            ) : null}
          </div>
        )}
        {winnerPickError && <p className="mt-2 text-sm text-rust">{winnerPickError}</p>}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-4">
        <select
          value={episodeId}
          onChange={(e) => confirmLeave() && setEpisodeId(e.target.value)}
          className="max-w-full rounded-md border border-surface2 bg-surface px-3 py-2 text-sm"
        >
          {episodes.map((ep) => (
            <option key={ep.id} value={ep.id}>
              Episode {ep.number}
              {ep.title ? ` — ${ep.title}` : ""}
              {ep.is_current ? " (current)" : ""}
              {ep.locked ? " (locked)" : ""}
            </option>
          ))}
        </select>
        {picksLocked && (
          <span className="rounded-full bg-rust/20 px-3 py-1 text-xs text-rust">
            Picks are locked for this episode
          </span>
        )}

      </div>

      {autoPicked && (
        <div className="mt-6 rounded-md border border-gold/30 bg-surface px-5 py-4">
          <p className="text-sm">
            You missed the deadline, so these picks were made for you: last week&apos;s, with random
            survivors in place of anyone voted out.
          </p>
          {lateMode ? (
            <p className="mt-2 text-sm text-gold">
              Change your picks below, then save. Saving uses one late pass.
            </p>
          ) : budget?.canUseLatePass ? (
            <button
              type="button"
              onClick={() => setLateMode(true)}
              className="mt-3 rounded-full border border-gold/50 px-4 py-1.5 text-sm text-gold hover:bg-gold/10"
            >
              Use a late pass ({budget.latePassesLeft} left)
            </button>
          ) : (
            <p className="mt-2 text-xs text-muted">
              {budget?.latePassesLeft === 0
                ? "You've used both late passes this season."
                : "Late passes only work before the episode is marked as watched."}
            </p>
          )}
        </div>
      )}

      {currentEpisode && watch.progress?.nextEpisode && watch.progress.nextEpisode < currentEpisode.number && (
        <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <p className="text-sm text-muted">
            {watch.progress.watchedThrough
              ? `Survivor cards are only up to date through Episode ${watch.progress.watchedThrough}.`
              : "Survivor cards show how everyone started the season."}
          </p>
          <WatchLink watch={watch} />
        </div>
      )}

      {game?.is_handicap && (
        <div className="mt-6 rounded-md border border-gold/30 bg-surface px-5 py-4">
          <span className="font-display text-lg">Other players&apos; picks</span>
          <p className="mt-1 text-xs text-muted">
            You can see everyone else&apos;s picks for this episode before locking in your own.
          </p>
          <UserPicksList
            groups={otherUserPicks}
            emptyMessage="No one else has made picks for this episode yet."
          />
        </div>
      )}

      {budget && (
        <div className="sticky top-2 z-20 mt-8 rounded-md border border-surface2 bg-surface px-5 py-4 shadow-lg shadow-black/40">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span className="text-sm text-muted">
              {totalUsed}/{budget.budget} multiplier points used
            </span>
            {!picksLocked && (
              <div className="flex items-center gap-4">
                {Object.keys(picks).length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPicks({});
                      setMessage(null);
                    }}
                    className="text-xs text-rust hover:underline"
                  >
                    Clear all
                  </button>
                ) : (
                  previousEpisode && (
                    <button
                      type="button"
                      onClick={copyLastWeek}
                      className="text-sm text-gold underline hover:text-parchment"
                    >
                      Start from last week&apos;s picks
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={submit}
                  disabled={saving || !isDirty || totalUsed !== budget.budget}
                  className="rounded-md bg-ember px-4 py-2 text-sm font-medium text-jungle transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  {saving ? "Saving…" : "Save picks"}
                </button>
              </div>
            )}
          </div>
          <div className="mt-3 flex gap-1.5">
            {Array.from({ length: budget.budget }).map((_, i) => (
              <span key={i} className={`pip ${i < totalUsed ? "filled" : ""}`} />
            ))}
          </div>
          {error && <p className="mt-3 text-sm text-rust">{error}</p>}
          {(message || (!picksLocked && isDirty)) && (
            <p className="mt-3 text-sm text-gold">
              {message}
              {!picksLocked && isDirty && (
                <>
                  {" "}
                  Unsaved changes.
                  {remaining > 0 && ` Assign ${remaining} more to save.`}
                  {remaining < 0 && ` Take off ${-remaining} to save.`}
                </>
              )}
            </p>
          )}
          {!picksLocked && !isDirty && !message && Object.keys(picks).length > 0 && (
            <p className="mt-3 text-sm text-muted">These picks are saved.</p>
          )}
          {budget.bonus > 0 && (
            <p className="mt-3 text-xs text-gold">
              +{budget.bonus} bonus multiplier{budget.bonus > 1 ? "s" : ""} for trailing the leader
              {(budget.previousEpisodeNumber ?? 0) <= (watch.progress?.watchedThrough ?? 0)
                ? ` by ${budget.leaderPoints - budget.userPoints} points after episode ${budget.previousEpisodeNumber}.`
                : "."}
            </p>
          )}
          {Object.keys(picks).length > 0 && (
            <div className="mt-4 flex gap-2 overflow-x-auto sm:flex-wrap">
              {Object.entries(picks).map(([survivorId, multiplier]) => {
                const survivor = survivors.find((s) => s.id === survivorId);
                if (!survivor) return null;
                const canIncrease =
                  multiplier < MAX_MULTIPLIER_PER_SURVIVOR && remaining > 0;
                return (
                  <div
                    key={survivorId}
                    className="flex shrink-0 items-center gap-2 rounded-full border border-gold/40 bg-surface2 px-3 py-1.5"
                  >
                    <span className="text-sm">{survivor.name}</span>
                    <button
                      type="button"
                      onClick={() => adjust(survivorId, -1)}
                      disabled={picksLocked}
                      className="h-5 w-5 rounded-full border border-surface2 text-xs disabled:opacity-30"
                      aria-label={`Decrease ${survivor.name} multiplier`}
                    >
                      −
                    </button>
                    <span className="w-5 text-center text-xs font-display text-ember">
                      {multiplier}×
                    </span>
                    <button
                      type="button"
                      onClick={() => adjust(survivorId, 1)}
                      disabled={!canIncrease || picksLocked}
                      className="h-5 w-5 rounded-full border border-surface2 text-xs disabled:opacity-30"
                      aria-label={`Increase ${survivor.name} multiplier`}
                    >
                      +
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="mt-8 rope-divider" />

      <div className="mt-6 flex items-center justify-end gap-2">
        <label className="text-xs text-muted" htmlFor="sort-by">
          Sort by:
        </label>
        <select
          id="sort-by"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="rounded-md border border-surface2 bg-surface px-3 py-1.5 text-sm"
        >
          <option value="alphabetical">Alphabetical</option>
          <option value="average">Average score</option>
          <option value="total">Total score</option>
        </select>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {sortedSurvivors.map((s) => {
          const multiplier = picks[s.id] || 0;
          const stats = survivorStats.get(s.id);
          // Spoiler-safe: whether they'd shown as eliminated as of this
          // episode, not whether they're eliminated now — see survivorStats.
          const eliminatedForEpisode = stats?.eliminated ?? false;
          const activeAdvantages = (s.advantages || []).filter((a) => a.status === "active");
          const canIncrease =
            multiplier < MAX_MULTIPLIER_PER_SURVIVOR && remaining > 0;

          return (
            <div
              key={s.id}
              className={`rounded-md border px-4 py-4 transition-colors ${
                eliminatedForEpisode
                  ? "border-surface2 bg-surface/20 opacity-50"
                  : multiplier > 0
                  ? "border-gold bg-gold/10 ring-1 ring-gold/40"
                  : "border-surface2 bg-surface/50"
              }`}
              style={
                s.current_tribe
                  ? { borderLeftColor: s.current_tribe.color, borderLeftWidth: "4px" }
                  : undefined
              }
            >
              <div className="flex items-start gap-3 sm:gap-4">
                <SurvivorAvatar
                  name={s.name}
                  photoUrl={s.photo_url}
                  className="h-14 w-14 sm:h-20 sm:w-20"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-display text-lg">
                        {s.name}
                        {s.is_host && (
                          <span className="ml-2 text-xs font-normal text-gold">Host</span>
                        )}
                        {eliminatedForEpisode && (
                          <span className="ml-2 text-xs font-normal text-rust">Eliminated</span>
                        )}
                      </p>
                      {!s.is_host && (
                        <p className="text-xs text-muted">
                          {s.tribe_history && s.tribe_history.length > 0 ? (
                            s.tribe_history.map((h, i, arr) => (
                              <span key={h.id}>
                                {i > 0 && <span className="mx-1 text-muted/40">→</span>}
                                <span
                                  className={i < arr.length - 1 ? "text-muted/50 line-through" : ""}
                                >
                                  {h.tribe_name}
                                </span>
                              </span>
                            ))
                          ) : (
                            "No tribe"
                          )}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => adjust(s.id, -1)}
                          disabled={eliminatedForEpisode || multiplier === 0 || picksLocked}
                          className="h-7 w-7 rounded-full border border-surface2 text-sm disabled:opacity-30"
                          aria-label={`Decrease ${s.name} multiplier`}
                        >
                          −
                        </button>
                        <span className="w-6 text-center font-display text-ember">
                          {multiplier > 0 ? `${multiplier}×` : "—"}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjust(s.id, 1)}
                          disabled={eliminatedForEpisode || !canIncrease || picksLocked}
                          className="h-7 w-7 rounded-full border border-surface2 text-sm disabled:opacity-30"
                          aria-label={`Increase ${s.name} multiplier`}
                        >
                          +
                        </button>
                      </div>
                      {s.id === winnerPickSurvivorId && (
                        <span className="whitespace-nowrap text-[10px] text-gold">
                          Winner pick{winnerPick?.weekly ? "" : " (+1)"}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                    <span>Points: {stats?.total ?? 0}</span>
                    <span>Avg: {stats ? stats.average.toFixed(1) : "0.0"}</span>
                    {!s.is_host && (
                      <span className={s.has_vote ? "text-muted" : "text-rust"}>
                        {s.has_vote ? "Can vote" : "No vote"}
                      </span>
                    )}
                  </div>

                  {game?.is_handicap && otherPicksBySurvivor.has(s.id) && (
                    <p className="mt-2 text-[11px] text-gold">
                      Picked by{" "}
                      {otherPicksBySurvivor
                        .get(s.id)!
                        .map((p) =>
                          p.multiplier > 1 ? `${p.user_name} (${p.multiplier})` : p.user_name
                        )
                        .join(", ")}
                    </p>
                  )}

                  {!s.is_host && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {activeAdvantages.length > 0 ? (
                        activeAdvantages.map((a) => (
                          <span
                            key={a.id}
                            className="rounded-full border px-2 py-0.5 text-[11px]"
                            style={{
                              borderColor: `${customAdvantageColors[a.type] ?? getAdvantageColor(a.type)}66`,
                              color: customAdvantageColors[a.type] ?? getAdvantageColor(a.type),
                            }}
                          >
                            {a.type}
                          </span>
                        ))
                      ) : (
                        <span className="text-[11px] text-muted">No advantages held</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

    </div>
  );
}
