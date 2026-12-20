import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/session";
import { getTriggerAction } from "@/lib/eventTriggers";
import { eventLabel } from "@/lib/eventCategories";
import { EventType } from "@/lib/types";
import { applyTrigger } from "@/lib/triggerEngine";
import { lockPicksForEpisode } from "@/lib/lockPicks";

// Logs one event per (survivor, event type) combination in a single request
// — e.g. 3 survivors x 2 event types = 6 events — for scenes where several
// people do the same thing, or one person does several things at once.
// For any combination that's a "trigger" event type, also applies its
// automatic effect (add/use an advantage, eliminate, change vote status)
// and records what changed on that event row, so Undo can reverse it later.
// Also locks picks for the episode — see lib/lockPicks.ts.
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  const body = await req.json();
  const { episode_id, survivor_ids, event_type_ids, entered_by_user_id } = body;

  if (
    !episode_id ||
    !Array.isArray(survivor_ids) ||
    survivor_ids.length === 0 ||
    !Array.isArray(event_type_ids) ||
    event_type_ids.length === 0
  ) {
    return NextResponse.json(
      {
        error:
          "episode_id, at least one survivor_id, and at least one event_type_id are required.",
      },
      { status: 400 }
    );
  }

  // event_type_ids can contain repeats (e.g. logging "Shares Information"
  // for a quantity > 1 — see QuantityStepper on the Episode Events page),
  // so validate against the de-duplicated set: a `WHERE id IN (...)` query
  // only ever returns one row per id no matter how many times it's
  // repeated in the array, so comparing lengths directly against the raw
  // (possibly-repeating) array would false-positive here.
  const uniqueEventTypeIds = Array.from(new Set(event_type_ids));

  // Snapshot each event type's point value NOW, same as the single-event
  // route, so later balance changes never retroactively alter these.
  const { data: types, error: typesError } = await supabaseAdmin
    .from("event_types")
    .select("id, point_value")
    .in("id", uniqueEventTypeIds);

  if (typesError) return NextResponse.json({ error: typesError.message }, { status: 500 });
  if (!types || types.length !== uniqueEventTypeIds.length) {
    return NextResponse.json({ error: "One or more event types not found." }, { status: 404 });
  }
  const pointByType = new Map(types.map((t) => [t.id, t.point_value]));

  const rows = survivor_ids.flatMap((survivor_id: string) =>
    event_type_ids.map((event_type_id: string) => ({
      episode_id,
      survivor_id,
      event_type_id,
      point_value: pointByType.get(event_type_id)!,
      entered_by_user_id: entered_by_user_id || null,
    }))
  );

  const lockError = await lockPicksForEpisode(episode_id);
  if (lockError) return NextResponse.json({ error: lockError }, { status: 500 });

  const { data, error } = await supabaseAdmin
    .from("events")
    .insert(rows)
    .select(
      "id, episode_id, survivor_id, event_type_id, point_value, created_at, survivors(name), event_types(category, subcategory, name)"
    );

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const warnings: string[] = [];
  const pendingTransfers: { event_id: string; survivor_id: string; survivor_name: string }[] = [];

  for (const ev of data || []) {
    const type = (ev as any).event_types as EventType | null;
    const survivorName = (ev as any).survivors?.name || "Survivor";
    if (!type) continue;

    const action = getTriggerAction(type);
    if (!action) continue;

    if (action.kind === "advantage_transfer") {
      pendingTransfers.push({ event_id: ev.id, survivor_id: ev.survivor_id, survivor_name: survivorName });
      continue;
    }

    const { effect, warning } = await applyTrigger(ev.survivor_id, action);
    if (warning) warnings.push(`${survivorName} — ${eventLabel(type)}: ${warning}`);
    if (effect) {
      await supabaseAdmin.from("events").update({ trigger_effect: effect }).eq("id", ev.id);
    }
  }

  return NextResponse.json({ events: data, warnings, pendingTransfers });
}
