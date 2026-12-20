"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AppUser,
  Episode,
  Survivor,
  EventType,
  SurvivorEvent,
  Tribe,
  LOCAL_STORAGE_KEY,
} from "@/lib/types";
import { getTriggerAction, isWinnerEvent } from "@/lib/eventTriggers";
import { eventLabel } from "@/lib/eventCategories";
import { useWatchProgress } from "@/lib/useWatchProgress";
import WatchLink from "@/components/WatchLink";
import EventRecorder, { LogEntry } from "./EventRecorder";

interface PendingTransfer {
  event_id: string;
  survivor_id: string;
  survivor_name: string;
}

export default function EventsPage() {
  const router = useRouter();
  const [user, setUser] = useState<AppUser | null>(null);

  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [survivors, setSurvivors] = useState<Survivor[]>([]);
  const [tribes, setTribes] = useState<Tribe[]>([]);
  const [eventTypes, setEventTypes] = useState<EventType[]>([]);
  const [events, setEvents] = useState<SurvivorEvent[]>([]);

  const [episodeId, setEpisodeId] = useState("");
  // What this admin has logged since opening the page, newest first.
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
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

  // Saves and undos run one at a time, in the order they were tapped, so
  // quick taps can't race each other (an elimination and its undo, say).
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = useCallback((task: () => Promise<void>) => {
    queue.current = queue.current.then(task).catch(() => {});
  }, []);
  const nextKey = useRef(1);
  const episodeIdRef = useRef("");
  const lockConfirmedFor = useRef("");

  const refreshEvents = useCallback(async () => {
    const id = episodeIdRef.current;
    if (!id) return;
    const res = await fetch(`/api/events?episode_id=${id}`);
    if (!res.ok) throw new Error();
    const list = await res.json();
    if (episodeIdRef.current === id) setEvents(list);
  }, []);

  // Don't let a tap that's still saving be lost by closing the page.
  const unsaved = entries.some((e) => e.status === "saving" || e.status === "undoing");
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  useEffect(() => {
    episodeIdRef.current = episodeId;
    if (!episodeId) return;
    setEvents([]);
    enqueue(refreshEvents);
    // Reset the filter when switching episodes — "My picks"/a specific
    // survivor carried over from a different episode isn't meaningful.
    setEventFilter("all");
  }, [episodeId, enqueue, refreshEvents]);

  useEffect(() => {
    if (!user || !episodeId) return;
    fetch(`/api/picks?episode_id=${episodeId}`)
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

  const episodeEntries = entries.filter((e) => e.episodeId === episodeId);
  const ownEventIds = new Set(episodeEntries.flatMap((e) => e.eventIds));
  // While the episode is hidden, the recorder only counts what this admin
  // logged, not what another admin who's ahead of them did.
  const recorderEvents = eventsHidden ? events.filter((ev) => ownEventIds.has(ev.id)) : events;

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

  async function refreshSurvivors() {
    const res = await fetch("/api/survivors");
    if (res.ok) setSurvivors(await res.json());
  }

  function updateEntry(key: number, patch: Partial<LogEntry>) {
    setEntries((prev) => prev.map((e) => (e.key === key ? { ...e, ...patch } : e)));
  }

  // Returns false if the admin backed out of a confirmation.
  function logEvent(who: Survivor[], type: EventType): boolean {
    if (!currentEpisode || !user) return false;
    const names = who.map((s) => s.name);
    const action = getTriggerAction(type);
    const isWinner = isWinnerEvent(type);

    // One tap logs, so the few that are a big deal to get wrong ask first.
    const asks: string[] = [];
    if (action?.kind === "set_eliminated" || isWinner) {
      asks.push(`Log "${eventLabel(type)}" for ${names.join(", ")}?`);
    }
    const locks = !currentEpisode.locked && lockConfirmedFor.current !== currentEpisode.id;
    if (locks) {
      asks.push(
        `This locks Episode ${currentEpisode.number} picks in every game. Undo won't unlock them.`
      );
    }
    if (asks.length > 0 && !window.confirm(asks.join("\n\n"))) return false;
    if (locks) lockConfirmedFor.current = currentEpisode.id;

    const epId = currentEpisode.id;
    const key = nextKey.current++;
    setEntries((prev) => [
      {
        key,
        episodeId: epId,
        survivorNames: names,
        eventName: eventLabel(type),
        points: type.point_value,
        status: "saving",
        eventIds: [],
        warnings: [],
        error: null,
      },
      ...prev,
    ]);

    enqueue(async () => {
      let res: Response;
      let data: any;
      try {
        res = await fetch("/api/events/bulk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            episode_id: epId,
            survivor_ids: who.map((s) => s.id),
            event_type_ids: [type.id],
            entered_by_user_id: user.id,
          }),
        });
        data = await res.json();
      } catch {
        updateEntry(key, {
          status: "failed",
          error: "the connection dropped. It may have gone through, so refresh the page to check.",
        });
        return;
      }
      if (!res.ok) {
        updateEntry(key, { status: "failed", error: data.error || "Something went wrong." });
        return;
      }
      updateEntry(key, {
        status: "saved",
        eventIds: data.events.map((ev: SurvivorEvent) => ev.id),
        warnings: data.warnings || [],
      });
      if (episodeIdRef.current === epId) setEvents((prev) => [...data.events, ...prev]);
      // Logging an event locks that episode's picks server-side — mirror it
      // here so the "Picks are locked" badge shows without a reload.
      setEpisodes((prev) => prev.map((ep) => (ep.id === epId ? { ...ep, locked: true } : ep)));
      if (locks) watch.refresh(); // the first event is what makes an episode count as aired
      // Before the transfer prompt opens, since it lists what they're holding.
      if (action) await refreshSurvivors().catch(() => {});
      setPendingTransfers((prev) => [...prev, ...(data.pendingTransfers || [])]);
    });
    return true;
  }

  function resolveTransfer(createdEvent?: SurvivorEvent) {
    setPendingTransfers((prev) => prev.slice(1));
    if (createdEvent) setEvents((prev) => [createdEvent, ...prev]);
    refreshSurvivors();
  }

  async function deleteEvent(id: string) {
    const res = await fetch(`/api/events?id=${id}`, { method: "DELETE" });
    if (!res.ok) throw new Error();
    setEntries((prev) =>
      prev
        .map((e) =>
          e.eventIds.includes(id) ? { ...e, eventIds: e.eventIds.filter((x) => x !== id) } : e
        )
        .filter((e) => e.status === "saving" || e.status === "failed" || e.eventIds.length > 0)
    );
  }

  // Refetches afterward rather than only dropping these ids — undoing a
  // trigger event (e.g. an advantage transfer) can cascade-delete a second
  // event server-side.
  function undoEvents(ids: string[], entryKey?: number) {
    setError(null);
    if (entryKey) updateEntry(entryKey, { status: "undoing" });
    enqueue(async () => {
      try {
        for (const id of ids) await deleteEvent(id);
      } catch {
        if (entryKey) updateEntry(entryKey, { status: "saved" });
        setError("That didn't undo. Try again.");
      }
      await Promise.all([refreshSurvivors(), refreshEvents()]);
    });
  }

  function clearAllEvents() {
    if (!currentEpisode || events.length === 0) return;
    const epId = currentEpisode.id;
    const label = `Episode ${currentEpisode.number}${currentEpisode.title ? ` — ${currentEpisode.title}` : ""}`;
    const confirmed = window.confirm(
      `Delete all ${events.length} event(s) logged for ${label}? This cannot be undone.`
    );
    if (!confirmed) return;
    setError(null);
    enqueue(async () => {
      try {
        const res = await fetch(`/api/events?episode_id=${epId}`, { method: "DELETE" });
        if (!res.ok) throw new Error();
        setEntries((prev) => prev.filter((e) => e.episodeId !== epId));
      } catch {
        setError("The events weren't cleared. Try again.");
      }
      await Promise.all([refreshSurvivors(), refreshEvents()]);
    });
  }

  if (!user) return null;

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">Episode Events</h1>
      {user.is_admin ? (
        <p className="mt-2 text-sm text-muted">
          Tap a survivor, then tap what they did. It's logged straight away for every game,
          and tapping again logs it again.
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
          className="max-w-full rounded-md border border-surface2 bg-surface px-3 py-2 text-sm"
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

      {user.is_admin && currentEpisode && (
        <EventRecorder
          survivors={survivors}
          tribes={tribes}
          eventTypes={eventTypes}
          customAdvantageColors={customAdvantageColors}
          events={recorderEvents}
          entries={episodeEntries}
          onLog={logEvent}
          onUndo={(entry) => undoEvents(entry.eventIds, entry.key)}
          onDismiss={(entry) => setEntries((prev) => prev.filter((e) => e.key !== entry.key))}
        />
      )}
      {user.is_admin && error && <p className="mt-3 text-sm text-rust">{error}</p>}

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
            <WatchLink watch={watch} />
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
                      <span className="text-muted"> — {ev.event_types && eventLabel(ev.event_types)} </span>
                      <span className="text-ember">
                        ({ev.point_value > 0 ? "+" : ""}
                        {ev.point_value})
                      </span>
                    </span>
                    {user.is_admin && (
                      <button
                        onClick={() => undoEvents([ev.id])}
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
