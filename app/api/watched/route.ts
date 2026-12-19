import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/session";
import { getWatchProgress, setWatched } from "@/lib/watchProgress";

// How far a user has watched — see lib/watchProgress.ts.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { user, denied } = await requireUser(req);
  if (denied) return denied;

  const { progress, error } = await getWatchProgress(user.id);
  if (error) return NextResponse.json({ error }, { status: 500 });
  return NextResponse.json(progress);
}

// Body: { episode_number, watched } — watched: false undoes it.
export async function POST(req: NextRequest) {
  const { user, denied } = await requireUser(req);
  if (denied) return denied;

  const { episode_number, watched } = await req.json();
  if (!Number.isInteger(episode_number) || typeof watched !== "boolean") {
    return NextResponse.json(
      { error: "episode_number and watched are required." },
      { status: 400 }
    );
  }
  const { progress, error } = await setWatched(user.id, episode_number, watched);
  if (error) return NextResponse.json({ error }, { status: 500 });
  return NextResponse.json(progress);
}
