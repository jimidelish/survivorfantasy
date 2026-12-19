import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/session";
import { computeMultiplierBudget } from "@/lib/multiplierBudget";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { user, denied } = await requireUser(req);
  if (denied) return denied;

  const episodeId = req.nextUrl.searchParams.get("episode_id");
  if (!episodeId) {
    return NextResponse.json({ error: "episode_id query param is required." }, { status: 400 });
  }

  const budget = await computeMultiplierBudget(user.id, episodeId);
  return NextResponse.json(budget);
}
