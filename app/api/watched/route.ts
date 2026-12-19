import { NextRequest, NextResponse } from "next/server";
import { getWatchProgress, setWatched } from "@/lib/watchProgress";

// How far a user has watched — see lib/watchProgress.ts.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("user_id");
  if (!userId) {
    return NextResponse.json({ error: "user_id query param is required." }, { status: 400 });
  }
  const { progress, error } = await getWatchProgress(userId);
  if (error) return NextResponse.json({ error }, { status: 500 });
  return NextResponse.json(progress);
}

// Body: { user_id, episode_number, watched } — watched: false undoes it.
export async function POST(req: NextRequest) {
  const { user_id, episode_number, watched } = await req.json();
  if (!user_id || !Number.isInteger(episode_number) || typeof watched !== "boolean") {
    return NextResponse.json(
      { error: "user_id, episode_number and watched are required." },
      { status: 400 }
    );
  }
  const { progress, error } = await setWatched(user_id, episode_number, watched);
  if (error) return NextResponse.json({ error }, { status: 500 });
  return NextResponse.json(progress);
}
