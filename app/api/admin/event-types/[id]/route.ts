import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/session";
import { isProtectedEvent } from "@/lib/eventTriggers";

// Inline point-value and/or name edit from the Scoring Guide page — a
// quick single-row balance/label change. See POST /api/admin/event-types
// for adding a new event type, and DELETE below for retiring one.
export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const params = await props.params;

  const body = await req.json();
  const updates: { point_value?: number; name?: string } = {};

  if (body.point_value !== undefined) {
    const pointValue = Number(body.point_value);
    if (!Number.isFinite(pointValue)) {
      return NextResponse.json({ error: "point_value must be a number." }, { status: 400 });
    }
    updates.point_value = pointValue;
  }

  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (!name) {
      return NextResponse.json({ error: "name can't be empty." }, { status: 400 });
    }

    const { data: existing, error: fetchError } = await supabaseAdmin
      .from("event_types")
      .select("category, subcategory, name")
      .eq("id", params.id)
      .single();
    if (fetchError || !existing) {
      return NextResponse.json({ error: "Event type not found." }, { status: 404 });
    }
    // The trigger engine looks these up by exact name — a
    // rename would silently detach it from elimination/advantage logic.
    if (isProtectedEvent(existing)) {
      return NextResponse.json(
        { error: "This event type powers built-in game logic and can't be renamed." },
        { status: 400 }
      );
    }
    updates.name = name;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from("event_types")
    .update(updates)
    .eq("id", params.id)
    .select("id, category, subcategory, name, point_value, active")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

// Soft-delete only (active = false) — the row (and its point_value) stays
// in place so events that already reference it keep their recorded points;
// it just drops out of the active Scoring Guide / Episode Events lists.
// Blocked for the event types with built-in effects, since the trigger engine
// looks those up by exact name — removing one would silently
// break elimination/advantage logging for anyone who later picks that name
// again expecting normal scoring only.
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const params = await props.params;

  const { data: existing, error: fetchError } = await supabaseAdmin
    .from("event_types")
    .select("id, category, subcategory, name")
    .eq("id", params.id)
    .single();

  if (fetchError || !existing) {
    return NextResponse.json({ error: "Event type not found." }, { status: 404 });
  }

  if (isProtectedEvent(existing)) {
    return NextResponse.json(
      { error: "This event type powers built-in game logic and can't be removed." },
      { status: 400 }
    );
  }

  const { error } = await supabaseAdmin
    .from("event_types")
    .update({ active: false })
    .eq("id", params.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
