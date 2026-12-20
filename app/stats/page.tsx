"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AppUser, GameStats, LOCAL_STORAGE_KEY } from "@/lib/types";
import { eventLabel } from "@/lib/eventCategories";
import { useGames } from "@/lib/useGames";
import { useWatchProgress } from "@/lib/useWatchProgress";
import CategoryLabel from "@/components/CategoryLabel";
import SurvivorAvatar from "@/components/SurvivorAvatar";
import WatchLink from "@/components/WatchLink";

const SHOWN = 10;

type SurvivorStat = GameStats["survivors"][number];
type EventStat = GameStats["events"][number];

const SURVIVOR_VIEWS = {
  spent: { label: "Most picked", note: (s: SurvivorStat) => `picked ${s.picked} times` },
  earned: { label: "Earned us the most", note: (s: SurvivorStat) => `${s.spent}× put on them` },
  scored: { label: "Top scorers", note: (s: SurvivorStat) => `picked ${s.picked} times` },
} as const;

const EVENT_VIEWS = {
  points: { label: "Most points", note: (e: EventStat) => `logged ${e.count}×` },
  count: { label: "Most often", note: (e: EventStat) => `${e.points} pts` },
} as const;

const number = (n: number) => n.toLocaleString("en-US");

export default function StatsPage() {
  const [user, setUser] = useState<AppUser | null>(null);
  const [checked, setChecked] = useState(false);
  const [stats, setStats] = useState<GameStats | null>(null);
  const [failed, setFailed] = useState(false);
  const [survivorView, setSurvivorView] = useState<keyof typeof SURVIVOR_VIEWS>("spent");
  const [eventView, setEventView] = useState<keyof typeof EVENT_VIEWS>("points");
  const watch = useWatchProgress(user);
  const games = useGames(user);
  const gameId = games?.current?.id;
  const watchedThrough = watch.progress?.watchedThrough;

  useEffect(() => {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      try {
        setUser(JSON.parse(raw));
      } catch {
        // ignore malformed storage
      }
    }
    setChecked(true);
  }, []);

  useEffect(() => {
    if (!gameId || !watchedThrough) return;
    let stale = false;
    setFailed(false);
    fetch("/api/stats")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((s) => !stale && setStats(s))
      .catch(() => !stale && setFailed(true));
    return () => {
      stale = true;
    };
  }, [gameId, watchedThrough]);

  if (!checked) return null;

  let body: React.ReactNode;
  if (!user) {
    body = (
      <p className="mt-8 text-sm">
        <Link href="/login" className="text-gold underline">
          Sign in
        </Link>{" "}
        to see your game&apos;s stats.
      </p>
    );
  } else if (games && !gameId) {
    body = <p className="mt-8 text-sm text-gold">You&apos;re not in a game this season.</p>;
  } else if (watchedThrough === 0) {
    body = <p className="mt-8 text-sm text-muted">Stats start once you&apos;ve watched Episode 1.</p>;
  } else if (failed) {
    body = <p className="mt-8 text-sm text-rust">Couldn&apos;t load the stats. Refresh to try again.</p>;
  } else if (!stats) {
    body = <p className="mt-8 text-sm text-muted">Loading stats…</p>;
  } else if (stats.events.length === 0) {
    body = <p className="mt-8 text-sm text-muted">Nothing has been logged yet.</p>;
  } else {
    const byCategory = new Map<string, number>();
    for (const e of stats.events) {
      byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.points);
    }
    const topEvent = [...stats.events].sort((a, b) => b.count - a.count)[0];
    const topPick = [...stats.survivors].sort((a, b) => b.spent - a.spent)[0];

    body = (
      <>
        <dl className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {stats.best_pick && (
            <Tile
              label="Best single pick"
              value={`${number(stats.best_pick.points)} pts`}
              note={`${stats.best_pick.player}: ${stats.best_pick.survivor} at ${stats.best_pick.multiplier}×, Episode ${stats.best_pick.episode}`}
            />
          )}
          {stats.best_survivor_episode && (
            <Tile
              label="Best survivor episode"
              value={`${number(stats.best_survivor_episode.points)} pts`}
              note={`${stats.best_survivor_episode.survivor}, Episode ${stats.best_survivor_episode.episode}`}
            />
          )}
          {topPick.spent > 0 && (
            <Tile
              label="Most picked"
              value={topPick.name}
              note={`${number(topPick.spent)} multiplier points across ${topPick.picked} picks`}
            />
          )}
          <Tile
            label="Most common event"
            value={eventLabel(topEvent)}
            note={`Logged ${number(topEvent.count)} times`}
          />
        </dl>

        {stats.players.length > 0 && (
          <Section title="Players" note="Weekly picks only, without winner-pick points.">
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[34rem] text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-2 pr-3 font-normal">Player</th>
                    <th className="px-3 text-right font-normal">Per episode</th>
                    <th className="px-3 text-right font-normal">Best week</th>
                    <th className="px-3 text-right font-normal">Weeks won</th>
                    <th className="px-3 text-right font-normal">Per multiplier point</th>
                    <th className="pl-3 font-normal">Favorite survivor</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {stats.players.map((p) => (
                    <tr key={p.id} className="border-t border-surface2">
                      <td className={`py-3 pr-3 ${p.id === user.id ? "text-gold" : ""}`}>{p.name}</td>
                      <td className="px-3 text-right">{p.average.toFixed(1)}</td>
                      <td className="whitespace-nowrap px-3 text-right">
                        {p.best_week!.points}{" "}
                        <span className="text-xs text-muted">Ep {p.best_week!.episode}</span>
                      </td>
                      <td className="px-3 text-right">{p.weeks_won}</td>
                      <td className="px-3 text-right">{p.per_point.toFixed(1)}</td>
                      <td className="pl-3">
                        {p.favorite?.survivor}{" "}
                        <span className="whitespace-nowrap text-xs text-muted">
                          {p.favorite?.spent}× in total
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        )}

        <Section
          title="Survivors"
          note={
            {
              spent: "Multiplier points everyone put on them.",
              earned: "Points they earned for the players who picked them.",
              scored: "Points from their own events, picked or not.",
            }[survivorView]
          }
        >
          <Choice views={SURVIVOR_VIEWS} value={survivorView} onChange={setSurvivorView} />
          <Bars
            key={survivorView}
            rows={stats.survivors.map((s) => ({
              id: s.id,
              label: (
                <span className="flex min-w-0 items-center gap-2">
                  <SurvivorAvatar name={s.name} photoUrl={s.photo_url} className="h-7 w-7 text-xs" />
                  <span className="truncate">{s.name}</span>
                </span>
              ),
              value: s[survivorView],
              note: SURVIVOR_VIEWS[survivorView].note(s),
            }))}
          />
        </Section>

        <Section title="Events" note="Everything logged for this season's survivors.">
          <Choice views={EVENT_VIEWS} value={eventView} onChange={setEventView} />
          <Bars
            key={eventView}
            rows={stats.events.map((e) => ({
              id: e.id,
              label: eventLabel(e),
              value: e[eventView],
              note: EVENT_VIEWS[eventView].note(e),
            }))}
          />
        </Section>

        <Section title="Where the points came from" note="Event points by category.">
          <Bars
            rows={Array.from(byCategory.entries()).map(([category, points]) => ({
              id: category,
              label: <CategoryLabel category={category} />,
              value: points,
            }))}
          />
        </Section>
      </>
    );
  }

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">Stats</h1>
      <p className="mt-2 flex flex-wrap gap-x-3 text-sm text-muted">
        <span>
          {watchedThrough ? `Season stats through Episode ${watchedThrough}.` : "Season stats."}
        </span>
        <WatchLink watch={watch} />
      </p>
      {body}
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-md border border-surface2 bg-surface px-4 py-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 font-display text-xl">{value}</dd>
      <dd className="mt-1 text-xs text-muted">{note}</dd>
    </div>
  );
}

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-12">
      <h2 className="font-display text-2xl font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-muted">{note}</p>
      <div className="mt-3 rope-divider" />
      {children}
    </section>
  );
}

function Choice<K extends string>({
  views,
  value,
  onChange,
}: {
  views: Record<K, { label: string }>;
  value: K;
  onChange: (key: K) => void;
}) {
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      {(Object.keys(views) as K[]).map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === value}
          onClick={() => onChange(key)}
          className={`rounded-full border px-4 py-1.5 text-sm ${
            key === value ? "border-gold bg-surface2" : "border-surface2 hover:border-gold/50"
          }`}
        >
          {views[key].label}
        </button>
      ))}
    </div>
  );
}

interface BarRow {
  id: string;
  label: React.ReactNode;
  value: number;
  note?: string;
}

// Biggest first. Every bar shows its number, so nothing depends on hovering.
function Bars({ rows }: { rows: BarRow[] }) {
  const [all, setAll] = useState(false);
  const sorted = rows.filter((r) => r.value !== 0).sort((a, b) => b.value - a.value);
  const max = Math.max(1, ...sorted.map((r) => r.value));
  return (
    <>
      <ol className="mt-4 space-y-2">
        {(all ? sorted : sorted.slice(0, SHOWN)).map((r) => (
          <li
            key={r.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 text-sm sm:grid-cols-[14rem_minmax(0,1fr)_9rem]"
          >
            <span className="min-w-0">{r.label}</span>
            <span className="order-last col-span-2 h-2.5 sm:order-none sm:col-span-1">
              <span
                className="block h-full rounded-r bg-gold"
                style={{ width: `${(Math.max(0, r.value) / max) * 100}%` }}
              />
            </span>
            <span className="whitespace-nowrap text-right tabular-nums sm:text-left">
              {number(r.value)}
              {r.note && <span className="ml-2 text-xs text-muted">{r.note}</span>}
            </span>
          </li>
        ))}
      </ol>
      {sorted.length > SHOWN && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="mt-4 text-sm text-muted underline hover:text-parchment"
        >
          {all ? "Show fewer" : `Show all ${sorted.length}`}
        </button>
      )}
    </>
  );
}
