"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AdminGame, Episode } from "@/lib/types";
import WatchedPanel from "./WatchedPanel";

interface GamePicks {
  game: AdminGame;
  missing: string[]; // members without picks for the active episode
}

async function getJson(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error();
  return res.json();
}

// The weekly routine in order: picks, events, who watched, next episode.
export default function ThisWeekTab() {
  const [episodes, setEpisodes] = useState<Episode[] | null>(null);
  const [games, setGames] = useState<GamePicks[]>([]);
  const [eventCount, setEventCount] = useState(0);
  const [title, setTitle] = useState("");
  const [isFinale, setIsFinale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const [eps, gameList]: [Episode[], AdminGame[]] = await Promise.all([
        getJson("/api/episodes"),
        getJson("/api/admin/games"),
      ]);
      const active = eps.find((e) => e.is_current);
      const [events, ...picks]: [unknown[], ...{ user_id: string }[][]] = active
        ? await Promise.all([
            getJson(`/api/events?episode_id=${active.id}`),
            ...gameList.map((g) => getJson(`/api/picks/all?episode_id=${active.id}&game_id=${g.id}`)),
          ])
        : [[]];
      setGames(
        gameList.map((game, i) => ({
          game,
          missing: game.members
            .filter((m) => !m.left && !picks[i]?.some((p) => p.user_id === m.user_id))
            .map((m) => m.name),
        }))
      );
      setEventCount(events.length);
      setEpisodes(eps);
    } catch {
      setError("Couldn't load this week. Refresh to try again.");
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  // Returns the saved episode, or null after showing what went wrong.
  async function save(url: string, method: string, body: object): Promise<Episode | null> {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok) return data;
    setError(data?.error || "That didn't save. Try again.");
    return null;
  }

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    await action();
    await refresh();
    setBusy(false);
  }

  if (!episodes) {
    return error ? (
      <p className="text-sm text-rust">{error}</p>
    ) : (
      <p className="text-sm text-muted">Loading…</p>
    );
  }

  const active = episodes.find((e) => e.is_current);
  const nextNumber = active ? active.number + 1 : (episodes[0]?.number ?? 1);
  const next = episodes.find((e) => e.number === nextNumber);

  async function lock(episode: Episode) {
    const missing = games.flatMap((g) => g.missing);
    const ok = window.confirm(
      `Lock Episode ${episode.number}'s picks?` +
        (missing.length > 0
          ? `\n\nNo picks yet: ${Array.from(new Set(missing)).join(", ")}. From Season 52 on, they get last week's picks.`
          : "")
    );
    if (ok) await run(() => save(`/api/episodes/${episode.id}`, "PATCH", { locked: true }));
  }

  async function startNext() {
    await run(async () => {
      const episode =
        next ??
        (await save("/api/episodes", "POST", { number: nextNumber, title: title.trim() || null }));
      if (!episode) return;
      const started = await save(`/api/episodes/${episode.id}`, "PATCH", {
        is_current: true,
        ...(isFinale ? { is_finale: true } : {}),
      });
      if (!started) return;
      setTitle("");
      setIsFinale(false);
    });
  }

  const primary =
    "rounded-md bg-ember px-4 py-2 text-sm font-medium text-jungle hover:opacity-90 disabled:opacity-40";

  return (
    <div>
      {error && <p className="mb-4 text-sm text-rust">{error}</p>}
      {games.length === 0 && (
        <p className="mb-6 text-sm text-gold">
          This season has no games yet. Create one for each group in the Games tab.
        </p>
      )}

      {active && (
        <>
          <h2 className="font-display text-2xl font-semibold">
            Episode {active.number}
            {active.title ? ` — ${active.title}` : ""}
            {active.is_finale && <span className="ml-3 text-sm text-gold">finale</span>}
          </h2>

          <Step number={1} title="Picks" done={active.locked}>
            {games.map(({ game, missing }) => {
              const total = game.members.filter((m) => !m.left).length;
              return (
                <p key={game.id} className="text-sm">
                  {games.length > 1 && <span className="text-muted">{game.name}: </span>}
                  {total - missing.length} of {total} in
                  {missing.length > 0 && (
                    <span className="text-gold"> · Waiting on {missing.join(", ")}</span>
                  )}
                </p>
              );
            })}
            {active.locked ? (
              <p className="mt-1 text-sm text-muted">Locked.</p>
            ) : (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => lock(active)} disabled={busy} className={primary}>
                  Lock picks
                </button>
                <span className="text-xs text-muted">Logging the first event also locks them.</span>
              </div>
            )}
          </Step>

          <Step number={2} title="Events" done={eventCount > 0}>
            <p className="text-sm">
              {eventCount === 0
                ? "Nothing logged yet."
                : `${eventCount} event${eventCount === 1 ? "" : "s"} logged.`}
            </p>
            <Link
              href="/events"
              className="mt-3 inline-block rounded-md border border-gold/50 px-4 py-2 text-sm text-gold hover:bg-gold/10"
            >
              Record events
            </Link>
          </Step>

          <Step number={3} title="Who has watched">
            <p className="text-sm text-muted">
              Players only see results for episodes they&apos;re marked as having watched.
            </p>
            {games.map(({ game }) => (
              <div key={game.id}>
                {games.length > 1 && <h4 className="mt-4 font-display text-base">{game.name}</h4>}
                {/* Reloads when locking changes which episodes have aired. */}
                <WatchedPanel key={`${active.id} ${active.locked} ${eventCount > 0}`} game={game} />
              </div>
            ))}
          </Step>
        </>
      )}

      {active?.is_finale ? (
        <Step number={4} title="Next season">
          <p className="text-sm text-muted">
            This is the finale. When the next cast is announced, upload it in Season Control, then
            create a game for each group.
          </p>
        </Step>
      ) : (
        <Step number={active ? 4 : 1} title={`Start Episode ${nextNumber}`}>
          {active && !active.locked ? (
            <p className="text-sm text-muted">Lock Episode {active.number}&apos;s picks first.</p>
          ) : (
            <>
              <p className="text-sm text-muted">
                This opens picks for Episode {nextNumber} and makes it the one everyone sees first.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  startNext();
                }}
                className="mt-3 flex flex-wrap items-center gap-3"
              >
                {!next && (
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Title (optional)"
                    aria-label="Episode title (optional)"
                    className="min-w-0 flex-1 rounded-md border border-surface2 bg-surface px-3 py-2 text-sm"
                  />
                )}
                {!episodes.some((e) => e.is_finale) && (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={isFinale}
                      onChange={(e) => setIsFinale(e.target.checked)}
                      className="accent-ember"
                    />
                    It&apos;s the finale
                  </label>
                )}
                <button type="submit" disabled={busy} className={primary}>
                  {busy ? "Saving…" : `Start Episode ${nextNumber}`}
                </button>
              </form>
              {isFinale && (
                <p className="mt-2 text-xs text-gold">From Season 52 on, finale budgets are smaller.</p>
              )}
            </>
          )}
        </Step>
      )}
    </div>
  );
}

function Step({
  number,
  title,
  done = false,
  children,
}: {
  number: number;
  title: string;
  done?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-5 flex gap-4 rounded-md border border-surface2 bg-surface/50 px-4 py-4">
      <span
        aria-hidden="true"
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-display text-sm ${
          done ? "border-gold bg-gold text-jungle" : "border-gold/50 text-gold"
        }`}
      >
        {done ? "✓" : number}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="font-display text-lg">
          {title}
          {done && <span className="sr-only"> (done)</span>}
        </h3>
        <div className="mt-1">{children}</div>
      </div>
    </section>
  );
}
