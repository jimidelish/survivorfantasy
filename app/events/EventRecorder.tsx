"use client";

import { useEffect, useMemo, useState } from "react";
import {
  EventType,
  Survivor,
  SurvivorEvent,
  Tribe,
  ADVANTAGE_COLORS,
  getAdvantageColor,
} from "@/lib/types";
import { getTriggerAction } from "@/lib/eventTriggers";
import { ADVANTAGES_CATEGORY, getCategoryStyle, groupByCategory } from "@/lib/eventCategories";
import CategoryLabel from "@/components/CategoryLabel";
import SurvivorAvatar from "@/components/SurvivorAvatar";

// One tap on the recorder: one event type, for one or several survivors.
export interface LogEntry {
  key: number;
  episodeId: string;
  survivorNames: string[];
  eventName: string;
  points: number; // per survivor
  status: "saving" | "saved" | "undoing" | "failed";
  eventIds: string[];
  warnings: string[];
  error: string | null;
}

const MOST_USED_COUNT = 12;
const RECENT_COUNT = 3;

const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;

// The admin logging form: tap a survivor, then tap what they did, and it's
// logged. There's no save button, so nearly every event is one or two taps.
export default function EventRecorder({
  survivors,
  tribes,
  eventTypes,
  customAdvantageColors,
  events,
  entries,
  onLog,
  onUndo,
  onDismiss,
}: {
  survivors: Survivor[];
  tribes: Tribe[];
  eventTypes: EventType[];
  customAdvantageColors: Record<string, string>;
  // What the "×2" counts are based on. The page leaves out events the admin
  // didn't log themselves while the episode is still hidden from them.
  events: SurvivorEvent[];
  entries: LogEntry[]; // newest first
  onLog: (who: Survivor[], type: EventType) => boolean;
  onUndo: (entry: LogEntry) => void;
  onDismiss: (entry: LogEntry) => void; // for saves that failed
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [several, setSeveral] = useState(false);
  const [showOut, setShowOut] = useState(false);
  const [search, setSearch] = useState("");
  const [openCategory, setOpenCategory] = useState(""); // "" = the first one
  const [usage, setUsage] = useState<Record<string, number>>({});

  useEffect(() => {
    // Only used for ordering, so if it fails the events are just alphabetical.
    fetch("/api/admin/event-types")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setUsage)
      .catch(() => {});
  }, []);

  const selected = survivors.filter((s) => selectedIds.includes(s.id));

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const ev of events) {
      const k = `${ev.survivor_id}:${ev.event_type_id}`;
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return map;
  }, [events]);

  const groups = useMemo(() => {
    const active = survivors.filter((s) => !s.eliminated && !s.is_host);
    const known = new Set(tribes.map((t) => t.id));
    return [
      ...tribes.map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        members: active.filter((s) => s.current_tribe_id === t.id),
      })),
      {
        id: "none",
        name: "No tribe",
        color: "#8FA294",
        members: active.filter((s) => !s.current_tribe_id || !known.has(s.current_tribe_id)),
      },
      { id: "host", name: "Host", color: "#8FA294", members: survivors.filter((s) => s.is_host) },
    ].filter((g) => g.members.length > 0);
  }, [survivors, tribes]);

  const out = survivors.filter((s) => s.eliminated);
  // Someone just voted out stays selected, so they stay visible too: things
  // like "Applause while Voted Out" get logged right after.
  const visibleOut = showOut ? out : out.filter((s) => selectedIds.includes(s.id));

  const byUse = useMemo(
    () =>
      [...eventTypes].sort(
        (a, b) => (usage[b.id] ?? 0) - (usage[a.id] ?? 0) || a.name.localeCompare(b.name)
      ),
    [eventTypes, usage]
  );
  const mostUsed = byUse.filter((t) => (usage[t.id] ?? 0) > 0).slice(0, MOST_USED_COUNT);

  const categories = useMemo(() => groupByCategory(byUse), [byUse]);
  const shown = categories.find(([category]) => category === openCategory) ?? categories[0];

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = byUse.filter((t) => {
    const text = `${t.category} ${t.name}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });

  function tapSurvivor(id: string) {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      return several ? [...prev, id] : [id];
    });
  }

  function tapGroup(memberIds: string[]) {
    const allOn = memberIds.every((id) => selectedIds.includes(id));
    setSeveral(true);
    setSelectedIds((prev) => {
      const others = several ? prev.filter((id) => !memberIds.includes(id)) : [];
      return allOn ? others : [...others, ...memberIds];
    });
  }

  function tapEvent(type: EventType) {
    if (selected.length === 0 || !onLog(selected, type)) return;
    // One person often does several things in a row, so they stay selected.
    // A group is usually one shared moment, so it clears.
    if (several) {
      setSelectedIds([]);
      setSeveral(false);
    }
  }

  // `context` is the category, shown where events from several are mixed.
  function eventButton(type: EventType, label = type.name, context?: string) {
    const times = selected.length === 1 ? counts.get(`${selected[0].id}:${type.id}`) ?? 0 : 0;
    return (
      <button
        key={type.id}
        type="button"
        disabled={selected.length === 0}
        onClick={() => tapEvent(type)}
        className={`flex items-center justify-between gap-2 rounded-md border text-left transition-colors enabled:active:border-ember enabled:active:bg-ember/30 disabled:opacity-50 ${
          context ? "min-h-[3.25rem] px-3 py-2 text-sm font-medium" : "min-h-[2.5rem] px-3 py-1.5 text-sm"
        } ${
          times > 0
            ? "border-gold/60 bg-surface2 text-parchment"
            : "border-surface2 bg-surface text-parchment enabled:hover:border-gold/50"
        }`}
      >
        <span>
          {label}
          {context && (
            <span className="block text-[11px] font-normal">
              <CategoryLabel category={context} />
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-xs">
          {times > 0 && <span className="font-semibold text-gold">×{times}</span>}
          <span className={type.point_value < 0 ? "text-rust" : "text-muted"}>
            {signed(type.point_value)}
          </span>
        </span>
      </button>
    );
  }

  function survivorButton(s: Survivor) {
    const on = selectedIds.includes(s.id);
    return (
      <button
        key={s.id}
        type="button"
        aria-pressed={on}
        onClick={() => tapSurvivor(s.id)}
        className={`flex w-[4.5rem] shrink-0 flex-col items-center gap-1 rounded-md border px-1 py-1.5 lg:w-auto ${
          on ? "border-gold bg-surface2" : "border-transparent hover:border-surface2"
        } ${s.eliminated && !on ? "opacity-50" : ""}`}
      >
        <SurvivorAvatar name={s.name} photoUrl={s.photo_url} className="h-11 w-11" />
        <span
          className={`line-clamp-2 w-full break-words text-center text-[11px] leading-tight ${
            on ? "text-parchment" : "text-muted"
          }`}
        >
          {s.name}
        </span>
      </button>
    );
  }

  const holding =
    selected.length === 1
      ? (selected[0].advantages ?? []).filter((a) => a.status === "active").map((a) => a.type)
      : [];
  // A save that failed stays on screen until it's dismissed, however much is
  // logged after it.
  const failed = entries.filter((e) => e.status === "failed");
  const worked = entries.filter((e) => e.status !== "failed");
  const recent = [...failed, ...worked.slice(0, RECENT_COUNT)];

  return (
    <div className="mt-6 lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start lg:gap-6">
      {/* Who: a strip across the top on phones, a column beside the events on
          wider screens. Either way it stays on screen while you scroll. */}
      <div className="sticky top-0 z-20 -mx-6 border-b border-surface2 bg-jungle px-6 py-3 lg:top-4 lg:mx-0 lg:flex lg:max-h-[calc(100vh-2rem)] lg:flex-col lg:rounded-md lg:border lg:bg-surface/50 lg:px-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0" aria-live="polite">
            <p className="font-display text-lg leading-tight">
              {selected.length === 0
                ? several
                  ? "Tap everyone involved"
                  : "Tap a survivor"
                : selected.length === 1
                  ? selected[0].name
                  : `${selected.length} survivors`}
            </p>
            {holding.length > 0 && (
              <p className="mt-0.5 text-xs text-muted">Holds: {holding.join(", ")}</p>
            )}
          </div>
          <button
            type="button"
            aria-pressed={several}
            onClick={() => {
              if (several) setSelectedIds([]);
              setSeveral(!several);
            }}
            className={`shrink-0 rounded-full border px-3 py-1 text-xs ${
              several ? "border-gold bg-gold text-jungle" : "border-surface2 text-muted hover:text-parchment"
            }`}
          >
            {several ? "Cancel" : "Select several"}
          </button>
        </div>

        <div className="mt-2 flex gap-4 overflow-x-auto pb-1 lg:block lg:min-h-0 lg:space-y-3 lg:overflow-y-auto lg:overflow-x-hidden">
          {groups.map((g) => (
            <div key={g.id} className="shrink-0">
              {g.id === "host" ? (
                <p className="text-xs text-muted">{g.name}</p>
              ) : (
                <button
                  type="button"
                  onClick={() => tapGroup(g.members.map((s) => s.id))}
                  className="text-xs font-medium hover:underline"
                  style={{ color: g.color }}
                >
                  {g.name} · select all
                </button>
              )}
              <div className="mt-1 flex gap-1 lg:grid lg:grid-cols-3">
                {g.members.map(survivorButton)}
              </div>
            </div>
          ))}
          {out.length > 0 && (
            <div className="shrink-0">
              <button
                type="button"
                aria-expanded={showOut}
                onClick={() => setShowOut(!showOut)}
                className="text-xs text-muted hover:text-parchment"
              >
                Out of the game ({out.length}) · {showOut ? "hide" : "show"}
              </button>
              <div className="mt-1 flex gap-1 lg:grid lg:grid-cols-3">
                {visibleOut.map(survivorButton)}
              </div>
            </div>
          )}
        </div>

        {recent.length > 0 && (
          <div className="mt-2 max-h-32 shrink-0 space-y-1.5 overflow-y-auto border-t border-surface2 pt-2 lg:max-h-48">
            <p className="hidden text-xs text-muted lg:block">Just logged</p>
            {recent.map((entry, i) => (
              // Phones only have room for the latest one, plus any failures.
              <div key={entry.key} className={i > failed.length ? "hidden lg:block" : ""}>
                <EntryRow entry={entry} onUndo={onUndo} onDismiss={onDismiss} />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-4 lg:mt-0">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Find an event…"
          aria-label="Find an event"
          className="w-full rounded-md border border-surface2 bg-surface px-3 py-2 text-sm"
        />

        {words.length > 0 ? (
          matches.length > 0 ? (
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {matches.map((t) => eventButton(t, t.name, t.category))}
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted">No events match that.</p>
          )
        ) : (
          <>
            {mostUsed.length > 0 && (
              <section className="mt-4">
                <h2 className="font-display text-lg">Most used</h2>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {mostUsed.map((t) => eventButton(t, t.name, t.category))}
                </div>
              </section>
            )}
            {shown && (
              <section className="mt-6">
                <div role="group" aria-label="Event categories" className="flex flex-wrap gap-2 text-sm">
                  {categories.map(([category]) => {
                    const on = category === shown[0];
                    return (
                      <button
                        key={category}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setOpenCategory(category)}
                        className={`rounded-full border px-3 py-1.5 ${
                          on ? "border-gold bg-surface2" : "border-surface2 hover:border-gold/50"
                        }`}
                      >
                        <CategoryLabel category={category} />
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3">
                  <CategoryButtons
                    category={shown[0]}
                    types={shown[1]}
                    customColors={customAdvantageColors}
                    eventButton={eventButton}
                  />
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function EntryRow({
  entry,
  onUndo,
  onDismiss,
}: {
  entry: LogEntry;
  onUndo: (entry: LogEntry) => void;
  onDismiss: (entry: LogEntry) => void;
}) {
  const who =
    entry.survivorNames.length > 3
      ? `${entry.survivorNames.length} survivors`
      : entry.survivorNames.join(", ");
  return (
    <div className="text-sm">
      <div className="flex items-start justify-between gap-3">
        <span className={entry.status === "failed" ? "text-rust" : ""}>
          {who} <span className="text-muted">— {entry.eventName}</span>{" "}
          <span className="text-ember">({signed(entry.points)})</span>
        </span>
        {entry.status === "saved" || entry.status === "failed" ? (
          <button
            type="button"
            onClick={() => (entry.status === "saved" ? onUndo(entry) : onDismiss(entry))}
            className="-my-1 shrink-0 px-2 py-1 text-xs text-gold hover:underline"
          >
            {entry.status === "saved" ? "Undo" : "Dismiss"}
          </button>
        ) : (
          <span className="shrink-0 px-2 text-xs text-muted">
            {entry.status === "saving" ? "Saving…" : "Undoing…"}
          </span>
        )}
      </div>
      {entry.error && <p className="text-xs text-rust">Not saved: {entry.error}</p>}
      {entry.warnings.map((w, i) => (
        <p key={i} className="text-xs text-gold">
          ⚠ {w}
        </p>
      ))}
    </div>
  );
}

// One category's buttons. Related events go together under one label: "Block a
// Vote - Obtains" and "Block a Vote - Uses" under "Block a Vote", every Jeffism
// under "Jeffism". Everything else is listed above those.
function CategoryButtons({
  category,
  types,
  customColors,
  eventButton,
}: {
  category: string;
  types: EventType[];
  customColors: Record<string, string>;
  eventButton: (type: EventType, label?: string) => React.ReactNode;
}) {
  const grouped = new Map<string, EventType[]>();
  for (const t of types) {
    const i = t.name.indexOf(" - ");
    if (i !== -1) grouped.set(t.name.slice(0, i), [...(grouped.get(t.name.slice(0, i)) ?? []), t]);
  }
  const isAdvantages = category === ADVANTAGES_CATEGORY;
  if (!isAdvantages) {
    // A label for a single event is just clutter.
    for (const [name, items] of Array.from(grouped.entries())) {
      if (items.length === 1) grouped.delete(name);
    }
  }
  const inGroup = new Set(Array.from(grouped.values()).flat());
  const standalone = types.filter((t) => !inGroup.has(t));

  return (
    <>
      {standalone.length > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {standalone.map((t) => eventButton(t))}
        </div>
      )}
      <div
        className={
          isAdvantages ? "mt-4 grid grid-cols-2 gap-x-2 gap-y-4 sm:grid-cols-3" : "mt-3 space-y-3"
        }
      >
        {Array.from(grouped.entries()).map(([name, items]) => (
          <div key={name}>
            <span
              className="inline-block rounded-full px-3 py-1 text-xs font-semibold text-jungle"
              style={{
                backgroundColor: isAdvantages
                  ? advantageColor(items[0], name, customColors)
                  : getCategoryStyle(category).color,
              }}
            >
              {name}
            </span>
            <div className={`mt-1.5 grid gap-1.5 ${isAdvantages ? "" : "grid-cols-2 sm:grid-cols-3"}`}>
              {(isAdvantages ? [...items].sort((a, b) => a.name.localeCompare(b.name)) : items).map((t) => eventButton(t, t.name.slice(name.length + 3))
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// The app's own color for that advantage: by name first, then by what the
// event grants (so "Hidden Immunity Idol" matches "Immunity Idol"), then a
// custom advantage's chosen color.
function advantageColor(t: EventType, name: string, customColors: Record<string, string>): string {
  if (name in ADVANTAGE_COLORS) return ADVANTAGE_COLORS[name];
  const action = getTriggerAction(t.category, t.name);
  if (action && "advantageType" in action) {
    return customColors[action.advantageType] ?? getAdvantageColor(action.advantageType);
  }
  return customColors[name] ?? getAdvantageColor(name);
}
