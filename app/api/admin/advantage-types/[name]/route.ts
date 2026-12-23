import { NextRequest, NextResponse } from "next/server";
import supabaseAdmin from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/session";
import { ADVANTAGES_CATEGORY, OBTAINS, USES } from "@/lib/eventCategories";

// Removes a custom advantage type from the Scoring Guide's Remove tab —
// soft-deletes its Obtains and Uses event types (active =
// false, same as removing any other event type: past events that already
// used them keep their recorded points) and deletes the advantage_types
// row. Survivors currently holding this advantage keep it — removal only
// retires it from future event logging, it never touches
// survivor_advantages. Only works for names in advantage_types, so the 9
// built-in ones can't be removed.
export const dynamic = "force-dynamic";

export async function DELETE(req: NextRequest, props: { params: Promise<{ name: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const params = await props.params;

  const name = decodeURIComponent(params.name);
  const { data: custom, error: customError } = await supabaseAdmin
    .from("advantage_types")
    .select("name")
    .eq("name", name)
    .maybeSingle();
  if (customError) return NextResponse.json({ error: customError.message }, { status: 500 });
  if (!custom) {
    return NextResponse.json(
      { error: "This advantage type can't be removed this way." },
      { status: 400 }
    );
  }

  const { error: deactivateError } = await supabaseAdmin
    .from("event_types")
    .update({ active: false })
    .eq("category", ADVANTAGES_CATEGORY)
    .in("subcategory", [OBTAINS, USES])
    .eq("name", name);
  if (deactivateError) {
    return NextResponse.json({ error: deactivateError.message }, { status: 500 });
  }

  const { error: deleteError } = await supabaseAdmin
    .from("advantage_types")
    .delete()
    .eq("name", name);
  if (deleteError) {
    return NextResponse.json({ error: deleteError.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
