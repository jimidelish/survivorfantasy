"use client";

import { useEffect, useState } from "react";
import { AdminGame, GameWatchStatus } from "@/lib/types";

type Member = GameWatchStatus["members"][number];

// Records who in a game has watched an episode. "Everyone watched" ticks
// people for you; "Change who's watched" starts from what's saved.
export default function WatchedPanel({ game }: { game: AdminGame }) {
  const [status, setStatus] = useState<GameWatchStatus | null>(null);
  const [episode, setEpisode] = useState<number | null>(null); // open when set
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const url = `/api/admin/games/${game.id}/watched`;

  // Reload when people are added or removed.
  const memberKey = game.members.filter((m) => !m.left).map((m) => m.user_id).join();
  useEffect(() => {
    let stale = false;
    setEpisode(null);
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((s) => !stale && setStatus(s))
      .catch(() => !stale && setError("Couldn't load who's watched. Refresh to try again."));
    return () => {
      stale = true;
    };
  }, [url, memberKey]);

  if (!status) return error ? <p className="mt-3 text-sm text-rust">{error}</p> : null;
  const { episodes, members } = status;
  if (episodes.length === 0 || members.length === 0) return null;
  const latest = episodes[episodes.length - 1];
  const behind = members.filter((m) => m.watched_through < latest);

  const previousOf = (n: number) => Math.max(0, ...episodes.filter((e) => e < n));
  const skipped = (m: Member, n: number) =>
    episodes.filter((e) => e > m.watched_through && e < n);

  // Anyone who'd be skipping an earlier episode starts unticked.
  function open(n: number, everyone: boolean) {
    setError("");
    setEpisode(n);
    setTicked(
      new Set(
        members
          .filter((m) => m.watched_through >= (everyone ? previousOf(n) : n))
          .map((m) => m.user_id)
      )
    );
  }

  async function save(n: number) {
    const mark = members.filter((m) => ticked.has(m.user_id) && m.watched_through < n);
    const unmark = members.filter((m) => !ticked.has(m.user_id) && m.watched_through >= n);
    if (mark.length > 0) {
      const names = (list: Member[]) => list.map((m) => m.name).join(", ");
      const losing = mark.filter((m) => m.late_pass_episodes.some((e) => e <= n));
      const lines = [`Show results through Episode ${n} to ${names(mark)}?`];
      if (losing.length > 0) {
        lines.push(`They could still use a late pass, and won't be able to after this: ${names(losing)}.`);
      }
      if (!window.confirm(lines.join("\n\n"))) return;
    }
    setSaving(true);
    setError("");
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        episode_number: n,
        mark: mark.map((m) => m.user_id),
        unmark: unmark.map((m) => m.user_id),
      }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setSaving(false);
    if (!res?.ok || !data) {
      setError(data?.error || "That didn't save. Try again.");
      return;
    }
    setStatus(data);
    setEpisode(null);
  }

  const small = "text-xs text-muted underline hover:text-parchment";
  if (episode === null) {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {behind.length > 0 ? (
          <button
            type="button"
            onClick={() => open(latest, true)}
            className="rounded-md bg-ember px-4 py-2 text-sm font-medium text-jungle hover:opacity-90"
          >
            Everyone watched Episode {latest}
          </button>
        ) : (
          <p className="text-sm text-muted">Everyone has watched Episode {latest}.</p>
        )}
        <button type="button" onClick={() => open(latest, false)} className={small}>
          Change who&apos;s watched
        </button>
        {behind.length > 0 && behind.length < members.length && (
          <p className="w-full text-xs text-muted">
            Not yet: {behind.map((m) => m.name).join(", ")}
          </p>
        )}
      </div>
    );
  }

  const changed = members.some((m) => ticked.has(m.user_id) !== m.watched_through >= episode);
  return (
    <div className="mt-4 rounded-md border border-surface2 bg-surface px-4 py-4">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Who has watched
        <select
          value={episode}
          onChange={(e) => open(Number(e.target.value), false)}
          className="rounded-md border border-surface2 bg-surface px-3 py-1.5 text-sm"
        >
          {[...episodes].reverse().map((n) => (
            <option key={n} value={n}>
              Episode {n}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-2 text-xs text-muted">
        Ticked players see results through this episode. Untick anyone who missed it.
      </p>
      <ul className="mt-3 space-y-2">
        {members.map((m) => {
          const missed = skipped(m, episode);
          const notes = [
            missed.length > 0 &&
              `Hasn't watched Episode${missed.length > 1 ? "s" : ""} ${missed.join(", ")} either`,
            m.watched_through < episode &&
              m.late_pass_episodes.some((e) => e <= episode) &&
              "Can still use a late pass",
            m.other_games.length > 0 && `Also applies in ${m.other_games.join(", ")}`,
          ].filter(Boolean);
          return (
            <li key={m.user_id}>
              <label className="flex cursor-pointer items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={ticked.has(m.user_id)}
                  onChange={() =>
                    setTicked((prev) => {
                      const next = new Set(prev);
                      if (!next.delete(m.user_id)) next.add(m.user_id);
                      return next;
                    })
                  }
                  className="mt-1 accent-ember"
                />
                <span>
                  {m.name}
                  {notes.length > 0 && (
                    <span className="block text-xs text-gold">{notes.join(" · ")}</span>
                  )}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex items-center gap-4">
        <button
          type="button"
          onClick={() => save(episode)}
          disabled={saving || !changed}
          className="rounded-md bg-ember px-4 py-2 text-sm font-medium text-jungle hover:opacity-90 disabled:opacity-40"
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => setEpisode(null)} className={small}>
          Cancel
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-rust">{error}</p>}
    </div>
  );
}
