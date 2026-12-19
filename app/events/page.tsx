"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AppUser,
  Episode,
  Survivor,
  EventType,
  SurvivorEvent,
  Tribe,
  LOCAL_STORAGE_KEY,
  ADVANTAGE_COLORS,
  getAdvantageColor,
} from "@/lib/types";
import { getTriggerAction } from "@/lib/eventTriggers";
import { useWatchProgress } from "@/lib/useWatchProgress";
import SurvivorAvatar from "@/components/SurvivorAvatar";
import WatchButton from "@/components/WatchButton";

interface PendingTransfer {
  event_id: string;
  survivor_id: string;
  survivor_name: string;
}

// The one event type that can be logged more than once per survivor in a
// single click — a quantity stepper appears next to its checkbox, and
// logging it N times just repeats its id N times in the bulk request
// (app/api/events/bulk's route has no dedup, so this needs no server
// change at all).
const REPEATABLE_EVENT_NAME = "Shares Knowledge";

export default function EventsPage() {
  const router = useRouter();
  const [user, setUser] = useState<AppUser | null>(null);

  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [survivors, setSurvivors] = useState<Survivor[]>([]);
  const [tribes, setTribes] = useState<Tribe[]>([]);
  const [eventTypes, setEventTypes] = useState<EventType[]>([]);
  const [events, setEvents] = useState<SurvivorEvent[]>([]);

  const [episodeId, setEpisodeId] = useState("");
  const [selectedSurvivorIds, setSelectedSurvivorIds] = useState<Set<string>>(new Set());
  const [selectedEventTypeIds, setSelectedEventTypeIds] = useState<Set<string>>(new Set());
  // event_type_id -> how many times to log it per survivor — only ever
  // shown/used for REPEATABLE_EVENT_NAME, but keyed generically.
  const [eventQuantities, setEventQuantities] = useState<Record<string, number>>({});
  const [toggledTribeIds, setToggledTribeIds] = useState<Set<string>>(new Set());
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [pendingTransfers, setPendingTransfers] = useState<PendingTransfer[]>([]);

  // "all", "mypicks", or a survivor id.
  const [eventFilter, setEventFilter] = useState("all");
  const [eventSort, setEventSort] = useState<"order" | "survivor">("order");
  const [myPickSurvivorIds, setMyPickSurvivorIds] = useState<Set<string>>(new Set());

  // Colors for custom advantage types (anything beyond the 9 built-ins) —
  // see lib/types.ts's getAdvantageColor, which falls back to a neutral
  // color when a type isn't found here either.
  const [customAdvantageColors, setCustomAdvantageColors] = useState<Record<string, string>>({});

  const watch = useWatchProgress(user);

  useEffect(() => {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      router.push("/login");
      return;
    }
    setUser(JSON.parse(raw));
  }, [router]);

  useEffect(() => {
    if (!user) return;
    Promise.all([
      fetch("/api/episodes").then((r) => r.json()),
      fetch("/api/survivors").then((r) => r.json()),
      fetch("/api/tribes").then((r) => r.json()),
      fetch("/api/event-types").then((r) => r.json()),
      fetch("/api/advantage-types").then((r) => r.json()),
    ]).then(([eps, survs, tribeList, types, customTypes]) => {
      setEpisodes(eps);
      setSurvivors(survs);
      setTribes(tribeList);
      setEventTypes(types);
      setCustomAdvantageColors(
        Object.fromEntries(
          (customTypes as { name: string; color: string }[]).map((t) => [t.name, t.color])
        )
      );
      const activeEpisode = eps.find((e: Episode) => e.is_current) || eps[eps.length - 1];
      if (activeEpisode) setEpisodeId(activeEpisode.id);
    });
  }, [user]);

  useEffect(() => {
    if (!episodeId) return;
    fetch(`/api/events?episode_id=${episodeId}`)
      .then((r) => r.json())
      .then(setEvents);
    // Reset the filter when switching episodes — "My picks"/a specific
    // survivor carried over from a different episode isn't meaningful.
    setEventFilter("all");
  }, [episodeId]);

  useEffect(() => {
    if (!user || !episodeId) return;
    fetch(`/api/picks?user_id=${user.id}&episode_id=${episodeId}`)
      .then((r) => r.json())
      .then((data: { survivor_id: string }[]) =>
        setMyPickSurvivorIds(new Set(data.map((p) => p.survivor_id)))
      );
  }, [user, episodeId]);

  const currentEpisode = episodes.find((e) => e.id === episodeId);

  // Spoiler gate on the event log itself — applies to everyone, admins
  // included, since logging an event and viewing the resulting list are
  // separate capabilities (the admin form below stays usable regardless).
  const watchedThrough = watch.progress?.watchedThrough ?? 0;
  const eventsHidden = !currentEpisode || !watch.progress || currentEpisode.number > watchedThrough;

  const filteredEvents = useMemo(() => {
    let list = events;
    if (eventFilter === "mypicks") {
      list = events.filter((ev) => myPickSurvivorIds.has(ev.survivor_id));
    } else if (eventFilter !== "all") {
      list = events.filter((ev) => ev.survivor_id === eventFilter);
    }
    if (eventSort === "survivor") {
      list = [...list].sort((a, b) =>
        (a.survivors?.name || "").localeCompare(b.survivors?.name || "")
      );
    }
    return list;
  }, [events, eventFilter, eventSort, myPickSurvivorIds]);

  const filteredTotal = useMemo(
    () => filteredEvents.reduce((sum, ev) => sum + ev.point_value, 0),
    [filteredEvents]
  );

  const groupedEventTypes = useMemo(() => {
    const groups = new Map<string, EventType[]>();
    for (const t of eventTypes) {
      if (!groups.has(t.category)) groups.set(t.category, []);
      groups.get(t.category)!.push(t);
    }
    return Array.from(groups.entries())
      .map(
        ([category, types]) =>
          [category, [...types].sort((a, b) => a.name.localeCompare(b.name))] as [
            string,
            EventType[]
          ]
      )
      .sort((a, b) => a[0].localeCompare(b[0]));
  }, [eventTypes]);

  function toggleSurvivor(id: string) {
    setSelectedSurvivorIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleEventType(id: string) {
    setSelectedEventTypeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleCategory(category: string) {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  }

  // A pure on/off toggle per tribe: turning it on checks every survivor
  // currently on that tribe, turning it off unchecks them — independent of
  // any other manual checkbox changes (it doesn't try to track whether
  // members are still all checked afterward).
  function toggleTribe(tribe: Tribe) {
    const turningOn = !toggledTribeIds.has(tribe.id);
    const memberIds = survivors.filter((s) => s.current_tribe_id === tribe.id).map((s) => s.id);

    setToggledTribeIds((prev) => {
      const next = new Set(prev);
      if (turningOn) next.add(tribe.id);
      else next.delete(tribe.id);
      return next;
    });

    setSelectedSurvivorIds((prev) => {
      const next = new Set(prev);
      for (const id of memberIds) {
        if (turningOn) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function refreshSurvivors() {
    fetch("/api/survivors")
      .then((r) => r.json())
      .then(setSurvivors);
  }

  async function logEvents(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setWarnings([]);
    if (!episodeId || !user || selectedSurvivorIds.size === 0 || selectedEventTypeIds.size === 0) {
      return;
    }
    setSubmitting(true);
    // Repeating an id N times in this array logs it N times per survivor —
    // the bulk route doesn't dedup, so this is all that's needed for
    // REPEATABLE_EVENT_NAME's quantity.
    const eventTypeIdsWithQuantity = Array.from(selectedEventTypeIds).flatMap((id) =>
      Array(eventQuantities[id] ?? 1).fill(id)
    );
    const res = await fetch("/api/events/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        episode_id: episodeId,
        survivor_ids: Array.from(selectedSurvivorIds),
        event_type_ids: eventTypeIdsWithQuantity,
        entered_by_user_id: user.id,
      }),
    });
    const data = await res.json();
    setSubmitting(false);
    if (!res.ok) {
      setError(data.error || "Something went wrong.");
      return;
    }
    setEvents((prev) => [...data.events, ...prev]);
    // Logging an event locks that episode's picks server-side — mirror it
    // here so the "Picks are locked" badge shows without a reload.
    setEpisodes((prev) => prev.map((ep) => (ep.id === episodeId ? { ...ep, locked: true } : ep)));
    watch.refresh(); // the first event is what makes an episode count as aired
    setWarnings(data.warnings || []);
    setPendingTransfers(data.pendingTransfers || []);
    if ((data.pendingTransfers || []).length > 0 || (data.warnings || []).length > 0) {
      refreshSurvivors();
    }
    setSelectedSurvivorIds(new Set());
    setSelectedEventTypeIds(new Set());
    setEventQuantities({});
    setToggledTribeIds(new Set());
    setExpandedCategories(new Set());
  }

  function resolveTransfer(createdEvent?: SurvivorEvent) {
    setPendingTransfers((prev) => prev.slice(1));
    if (createdEvent) setEvents((prev) => [createdEvent, ...prev]);
    refreshSurvivors();
  }

  function refreshEvents() {
    if (!episodeId) return;
    fetch(`/api/events?episode_id=${episodeId}`)
      .then((r) => r.json())
      .then(setEvents);
  }

  async function undoEvent(id: string) {
    await fetch(`/api/events?id=${id}`, { method: "DELETE" });
    // Refetch rather than locally filtering out just this id — undoing a
    // trigger event (e.g. an advantage transfer) can cascade-delete a
    // second event server-side, which a local filter wouldn't know about.
    refreshEvents();
    refreshSurvivors();
  }

  async function clearAllEvents() {
    if (!episodeId || events.length === 0) return;
    const label = currentEpisode
      ? `Episode ${currentEpisode.number}${currentEpisode.title ? ` — ${currentEpisode.title}` : ""}`
      : "this episode";
    const confirmed = window.confirm(
      `Delete all ${events.length} event(s) logged for ${label}? This cannot be undone.`
    );
    if (!confirmed) return;
    await fetch(`/api/events?episode_id=${episodeId}`, { method: "DELETE" });
    setEvents([]);
    refreshSurvivors();
  }

  if (!user) return null;

  const totalEventTypeQuantity = Array.from(selectedEventTypeIds).reduce(
    (sum, id) => sum + (eventQuantities[id] ?? 1),
    0
  );
  const eventCount = selectedSurvivorIds.size * totalEventTypeQuantity;

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">Episode Events</h1>
      {user.is_admin ? (
        <p className="mt-2 text-sm text-muted">
          Log what happened this episode. Points flow to whoever drafted each survivor,
          multiplied by their assigned multiplier. Episode locking and the active episode
          are managed from Admin &gt; Season Control.
        </p>
      ) : (
        <p className="mt-2 text-sm text-muted">
          What's been logged for this episode so far. Points flow to whoever drafted each
          survivor, multiplied by their assigned multiplier.
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-4">
        <select
          value={episodeId}
          onChange={(e) => setEpisodeId(e.target.value)}
          className="rounded-md border border-surface2 bg-surface px-3 py-2 text-sm"
        >
          {episodes.map((ep) => (
            <option key={ep.id} value={ep.id}>
              Episode {ep.number}
              {ep.title ? ` — ${ep.title}` : ""}
              {ep.is_current ? " (current)" : ""}
            </option>
          ))}
        </select>
        {currentEpisode?.locked && (
          <span className="rounded-full bg-rust/20 px-3 py-1 text-xs text-rust">
            Picks are locked for this episode
          </span>
        )}
      </div>

      <div className="mt-8 rope-divider" />

      {user.is_admin && (
      <form onSubmit={logEvents} className="mt-6">
        <p className="font-display text-lg">Who</p>

        {tribes.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {tribes.map((t) => {
              const on = toggledTribeIds.has(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggleTribe(t)}
                  className="rounded-full border px-3 py-1.5 text-xs font-medium transition-colors"
                  style={
                    on
                      ? { backgroundColor: t.color, borderColor: t.color, color: "#161F1A" }
                      : { borderColor: `${t.color}66`, color: t.color }
                  }
                >
                  {t.name}
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {survivors.map((s) => {
            const checked = selectedSurvivorIds.has(s.id);
            return (
              <label
                key={s.id}
                className={`flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 ${
                  checked ? "border-gold/50 bg-surface" : "border-surface2 bg-surface/50"
                } ${s.eliminated ? "opacity-50" : ""}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleSurvivor(s.id)}
                  className="h-4 w-4 shrink-0"
                />
                <SurvivorAvatar name={s.name} photoUrl={s.photo_url} className="h-10 w-10" />
                <span className="text-sm">
                  {s.name}
                  {s.eliminated && <span className="ml-2 text-[10px] text-rust">Eliminated</span>}
                </span>
              </label>
            );
          })}
        </div>

        <p className="mt-8 font-display text-lg">What</p>
        <div className="mt-2 space-y-2">
          {groupedEventTypes.map(([category, types]) => {
            const expanded = expandedCategories.has(category);
            const checkedCount = types.filter((t) => selectedEventTypeIds.has(t.id)).length;
            return (
              <div key={category} className="rounded-md border border-surface2 bg-surface/50">
                <button
                  type="button"
                  onClick={() => toggleCategory(category)}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium text-parchment"
                >
                  <span>
                    {category}
                    {checkedCount > 0 && (
                      <span className="ml-2 text-xs text-gold">({checkedCount})</span>
                    )}
                  </span>
                  <span className="text-muted">{expanded ? "▲" : "▼"}</span>
                </button>
                {expanded && category === "Advantages" ? (
                  <AdvantageCategoryBody
                    types={types}
                    selectedEventTypeIds={selectedEventTypeIds}
                    onToggle={toggleEventType}
                    customColors={customAdvantageColors}
                    eventQuantities={eventQuantities}
                    onQuantityChange={(id, v) =>
                      setEventQuantities((prev) => ({ ...prev, [id]: v }))
                    }
                  />
                ) : (
                  expanded && (
                    <div className="grid grid-cols-2 gap-1 border-t border-surface2 px-3 py-2">
                      {types.map((t) => {
                        const checked = selectedEventTypeIds.has(t.id);
                        return (
                          <div key={t.id} className="flex items-center gap-1">
                            <label
                              className={`flex flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${
                                checked ? "bg-surface text-parchment" : "text-muted hover:bg-surface"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleEventType(t.id)}
                                className="h-4 w-4 shrink-0"
                              />
                              {t.name} ({t.point_value > 0 ? "+" : ""}
                              {t.point_value})
                            </label>
                            {t.name === REPEATABLE_EVENT_NAME && (
                              <QuantityStepper
                                value={eventQuantities[t.id] ?? 1}
                                onChange={(v) =>
                                  setEventQuantities((prev) => ({ ...prev, [t.id]: v }))
                                }
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-4">
          <button
            type="submit"
            disabled={submitting || selectedSurvivorIds.size === 0 || selectedEventTypeIds.size === 0}
            className="rounded-md bg-ember px-5 py-2 font-medium text-jungle hover:opacity-90 disabled:opacity-40"
          >
            {submitting ? "Logging…" : "Log event(s)"}
          </button>
          {eventCount > 0 && (
            <span className="text-sm text-muted">
              This will log {eventCount} event{eventCount > 1 ? "s" : ""} (
              {selectedSurvivorIds.size} survivor{selectedSurvivorIds.size > 1 ? "s" : ""} ×{" "}
              {selectedEventTypeIds.size} event type{selectedEventTypeIds.size > 1 ? "s" : ""}).
            </span>
          )}
        </div>
      </form>
      )}
      {user.is_admin && error && <p className="mt-3 text-sm text-rust">{error}</p>}
      {user.is_admin && warnings.length > 0 && (
        <ul className="mt-3 space-y-1">
          {warnings.map((w, i) => (
            <li key={i} className="text-sm text-gold">
              ⚠ {w}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold">Events this episode</h2>
          {user.is_admin && events.length > 0 && (
            <button onClick={clearAllEvents} className="text-xs text-rust hover:underline">
              Clear all events
            </button>
          )}
        </div>

        {eventsHidden ? (
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <p className="text-sm text-muted">
              {!currentEpisode || !watch.progress
                ? "Loading…"
                : !watch.progress.nextEpisode
                  ? `Episode ${currentEpisode.number} hasn't aired yet.`
                  : `Episode ${currentEpisode.number} is hidden until you've watched it.`}
            </p>
            <WatchButton watch={watch} />
          </div>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
                className="rounded-md border border-surface2 bg-surface px-3 py-1.5 text-sm"
              >
                <option value="all">All events</option>
                <option value="mypicks">My picks</option>
                {[...survivors]
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>

              <span className="text-xs text-muted">Sort by:</span>
              <select
                value={eventSort}
                onChange={(e) => setEventSort(e.target.value as typeof eventSort)}
                className="rounded-md border border-surface2 bg-surface px-3 py-1.5 text-sm"
              >
                <option value="order">Event order</option>
                <option value="survivor">Survivor name</option>
              </select>

              {eventFilter !== "all" && eventFilter !== "mypicks" && (
                <span className="text-sm text-gold">
                  Total: {filteredTotal > 0 ? "+" : ""}
                  {filteredTotal}
                </span>
              )}
            </div>

            {events.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Nothing logged yet.</p>
            ) : filteredEvents.length === 0 ? (
              <p className="mt-3 text-sm text-muted">No events match this filter.</p>
            ) : (
              <ul className="mt-3 divide-y divide-surface2">
                {filteredEvents.map((ev) => (
                  <li key={ev.id} className="flex items-center justify-between py-3">
                    <span className="text-sm">
                      <span className="text-parchment">{ev.survivors?.name}</span>
                      <span className="text-muted"> — {ev.event_types?.name} </span>
                      <span className="text-ember">
                        ({ev.point_value > 0 ? "+" : ""}
                        {ev.point_value})
                      </span>
                    </span>
                    {user.is_admin && (
                      <button
                        onClick={() => undoEvent(ev.id)}
                        className="text-xs text-muted hover:text-rust"
                      >
                        Undo
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      {user.is_admin && pendingTransfers[0] && (
        <AdvantageTransferModal
          key={pendingTransfers[0].event_id}
          transfer={pendingTransfers[0]}
          survivor={survivors.find((s) => s.id === pendingTransfers[0].survivor_id)}
          allSurvivors={survivors}
          onResolved={resolveTransfer}
          onSkip={() => resolveTransfer()}
        />
      )}
    </div>
  );
}

function AdvantageTransferModal({
  transfer,
  survivor,
  allSurvivors,
  onResolved,
  onSkip,
}: {
  transfer: PendingTransfer;
  survivor: Survivor | undefined;
  allSurvivors: Survivor[];
  onResolved: (createdEvent?: SurvivorEvent) => void;
  onSkip: () => void;
}) {
  const activeAdvantages = (survivor?.advantages || []).filter((a) => a.status === "active");
  const [advantageId, setAdvantageId] = useState(activeAdvantages[0]?.id || "");
  const [disposition, setDisposition] = useState<"used" | "given">("used");
  const [recipientId, setRecipientId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recipientOptions = allSurvivors.filter((s) => s.id !== transfer.survivor_id && !s.eliminated);

  async function submit() {
    if (!advantageId || (disposition === "given" && !recipientId)) return;
    setSubmitting(true);
    setError(null);
    const res = await fetch(`/api/events/${transfer.event_id}/advantage-transfer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        advantage_id: advantageId,
        disposition,
        recipient_survivor_id: disposition === "given" ? recipientId : undefined,
      }),
    });
    const data = await res.json();
    setSubmitting(false);
    if (!res.ok) {
      setError(data.error || "Something went wrong.");
      return;
    }
    onResolved(data.createdEvent || undefined);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-jungle/80 px-4">
      <div className="w-full max-w-md rounded-md border border-surface2 bg-surface px-5 py-5">
        <h3 className="font-display text-lg">{transfer.survivor_name}</h3>
        <p className="mt-1 text-xs text-muted">Advantage given to/used for someone else</p>

        {activeAdvantages.length === 0 ? (
          <p className="mt-4 text-sm text-muted">
            {transfer.survivor_name} has no active advantages to choose from — you can resolve
            this manually later in Admin &gt; Update Survivors.
          </p>
        ) : (
          <>
            <label className="mt-4 block text-xs text-muted">Which advantage?</label>
            <select
              value={advantageId}
              onChange={(e) => setAdvantageId(e.target.value)}
              className="mt-1 w-full rounded-md border border-surface2 bg-surface2 px-3 py-2 text-sm"
            >
              {activeAdvantages.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.type}
                </option>
              ))}
            </select>

            <label className="mt-4 block text-xs text-muted">Given away, or used themselves?</label>
            <div className="mt-1 flex gap-2">
              <button
                type="button"
                onClick={() => setDisposition("used")}
                className={`flex-1 rounded-md border px-3 py-2 text-sm ${
                  disposition === "used"
                    ? "border-gold/50 bg-surface2 text-parchment"
                    : "border-surface2 text-muted"
                }`}
              >
                Used for someone
              </button>
              <button
                type="button"
                onClick={() => setDisposition("given")}
                className={`flex-1 rounded-md border px-3 py-2 text-sm ${
                  disposition === "given"
                    ? "border-gold/50 bg-surface2 text-parchment"
                    : "border-surface2 text-muted"
                }`}
              >
                Given to someone
              </button>
            </div>

            {disposition === "given" && (
              <>
                <label className="mt-4 block text-xs text-muted">Given to whom?</label>
                <select
                  value={recipientId}
                  onChange={(e) => setRecipientId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-surface2 bg-surface2 px-3 py-2 text-sm"
                >
                  <option value="">Select a survivor…</option>
                  {recipientOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </>
            )}
          </>
        )}

        {error && <p className="mt-3 text-sm text-rust">{error}</p>}

        <div className="mt-5 flex items-center justify-between gap-3">
          <button type="button" onClick={onSkip} className="text-xs text-muted hover:text-rust">
            Skip (resolve manually later)
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={
              submitting ||
              activeAdvantages.length === 0 ||
              !advantageId ||
              (disposition === "given" && !recipientId)
            }
            className="rounded-md bg-ember px-4 py-2 text-sm font-medium text-jungle hover:opacity-90 disabled:opacity-40"
          >
            {submitting ? "Saving…" : "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Groups advantage event types by the part of their name before " - " (e.g.
// "Block a Vote - Obtains" / "Block a Vote - Uses" become one "Block a
// Vote" group with "- Obtains"/"- Uses" entries) into colored pills, so the
// Advantages category reads as a handful of advantage types rather than a
// flat alphabetical list. Event types that don't follow that "X - Y"
// pattern (e.g. "Finds Advantage Clue", admin-added ones with no fixed
// shape) just render as plain checkboxes below, same as every other
// category.
function AdvantageCategoryBody({
  types,
  selectedEventTypeIds,
  onToggle,
  customColors,
  eventQuantities,
  onQuantityChange,
}: {
  types: EventType[];
  selectedEventTypeIds: Set<string>;
  onToggle: (id: string) => void;
  customColors: Record<string, string>;
  eventQuantities: Record<string, number>;
  onQuantityChange: (id: string, value: number) => void;
}) {
  const groupMap = new Map<string, { suffix: string; t: EventType }[]>();
  const standalone: EventType[] = [];

  for (const t of types) {
    const idx = t.name.indexOf(" - ");
    if (idx === -1) {
      standalone.push(t);
      continue;
    }
    const prefix = t.name.slice(0, idx);
    const suffix = t.name.slice(idx + 3);
    if (!groupMap.has(prefix)) groupMap.set(prefix, []);
    groupMap.get(prefix)!.push({ suffix, t });
  }

  const groups = Array.from(groupMap.entries())
    .map(
      ([prefix, items]) =>
        [
          prefix,
          [...items].sort(
            (a, b) => b.t.point_value - a.t.point_value || a.suffix.localeCompare(b.suffix)
          ),
        ] as [string, { suffix: string; t: EventType }[]]
    )
    .sort((a, b) => a[0].localeCompare(b[0]));

  standalone.sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="border-t border-surface2 px-3 py-3">
      <div className="flex flex-wrap gap-6">
        {groups.map(([prefix, items]) => (
          <div key={prefix} className="min-w-[9rem]">
            <span
              className="inline-block rounded-full px-3 py-1 text-xs font-semibold text-jungle"
              style={{ backgroundColor: advantagePillColor(items[0].t, prefix, customColors) }}
            >
              {prefix}
            </span>
            <div className="mt-2 space-y-1">
              {items.map(({ suffix, t }) => {
                const checked = selectedEventTypeIds.has(t.id);
                return (
                  <label
                    key={t.id}
                    className={`flex cursor-pointer items-center gap-2 py-0.5 text-sm ${
                      checked ? "text-parchment" : "text-muted hover:text-parchment"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggle(t.id)}
                      className="h-4 w-4 shrink-0"
                    />
                    - {suffix} ({t.point_value > 0 ? "+" : ""}
                    {t.point_value})
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {standalone.length > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-1 border-t border-surface2 pt-3">
          {standalone.map((t) => {
            const checked = selectedEventTypeIds.has(t.id);
            return (
              <div key={t.id} className="flex items-center gap-1">
                <label
                  className={`flex flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${
                    checked ? "bg-surface text-parchment" : "text-muted hover:bg-surface"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggle(t.id)}
                    className="h-4 w-4 shrink-0"
                  />
                  {t.name} ({t.point_value > 0 ? "+" : ""}
                  {t.point_value})
                </label>
                {t.name === REPEATABLE_EVENT_NAME && (
                  <QuantityStepper
                    value={eventQuantities[t.id] ?? 1}
                    onChange={(v) => onQuantityChange(t.id, v)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Matches the pill's color to the app's existing advantage color system
// where possible — an exact prefix match (most of them: "Block a Vote",
// "Extra Vote", "Beware Advantage", etc.) first, then the trigger's own
// advantageType for names that don't match verbatim (e.g. "Hidden Immunity
// Idol - Obtains" still resolves to the "Immunity Idol" color via its
// trigger), then a custom advantage type's chosen color (customColors, from
// /api/advantage-types), then a neutral fallback.
function advantagePillColor(
  t: EventType,
  prefix: string,
  customColors: Record<string, string>
): string {
  if (prefix in ADVANTAGE_COLORS) return ADVANTAGE_COLORS[prefix];
  const action = getTriggerAction(t.category, t.name);
  if (action && "advantageType" in action) {
    return customColors[action.advantageType] ?? getAdvantageColor(action.advantageType);
  }
  return customColors[prefix] ?? "#8FA294";
}

// A small -/+ counter, min 1 — used next to REPEATABLE_EVENT_NAME's
// checkbox (as a sibling, not nested inside its <label>, so clicking the
// buttons never also toggles the checkbox) to say how many times to log it
// per selected survivor.
function QuantityStepper({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      <span className="text-xs text-muted"># of people:</span>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          onChange(Math.max(1, value - 1));
        }}
        className="h-5 w-5 rounded border border-surface2 text-xs leading-none text-muted hover:border-gold/50"
        aria-label="Decrease quantity"
      >
        −
      </button>
      <span className="w-4 text-center text-xs text-parchment">{value}</span>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          onChange(value + 1);
        }}
        className="h-5 w-5 rounded border border-surface2 text-xs leading-none text-muted hover:border-gold/50"
        aria-label="Increase quantity"
      >
        +
      </button>
    </span>
  );
}
